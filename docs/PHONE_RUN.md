# Running Fixline on a physical phone

Status: not done yet (`docs/STATUS.md`, "Next (needs Dhruv)"). So far the app has run only in the iOS Simulator and the Android emulator. This page is how to run it on your own iPhone or Android phone in Expo Go, against the real model on this Mac, and what to check.

Never commit or post your Mac's address, a tunnel URL or a screenshot that shows one. A reachable API can be used by anyone who has the address.

## 1. Before you start
- The phone and the Mac are on the same Wi-Fi, and it's a network you trust (home, not a café). For Android over USB, see §3b instead.
- Expo Go is installed on the phone and supports SDK 58 (Expo Go, then Settings, lists the supported SDKs). If the store's Expo Go no longer supports SDK 58, stop and tell Claude.
- The Mac is plugged in with the lid open.
- `mobile/.env` already has `EXPO_PUBLIC_CONVEX_URL` set to the cloud deployment, so the Map tab works on a phone. You don't need to edit `mobile/.env` for this run. If the Map tab says it isn't connected, note it and carry on with the rest.
- On iPhone, the first time Expo Go connects it asks for Local Network access. Allow it, or neither Expo nor the API can be reached.

## 2. Start a phone-reachable API (keyless)
The shared API listens on `127.0.0.1:8000`, which the phone can't reach. Start a second copy on port 8001, bound only to the Mac's Wi-Fi address. It can't reach Anthropic: the command removes every Anthropic credential the SDK reads (not only `ANTHROPIC_API_KEY`) and points the SDK at a closed local port, so a `/report` call fails locally and spends nothing.

First run `ipconfig getifaddr en0`. It should print the Mac's Wi-Fi address (on this Mac, Wi-Fi is `en0`). If it prints nothing, the Mac isn't on Wi-Fi: connect it and run it again. `networksetup -listallhardwareports` shows which device is Wi-Fi. Then:
```bash
cd /Users/dhruvsood/snap311 && IP="$(ipconfig getifaddr en0)" && [ -n "$IP" ] && unset ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN ANTHROPIC_PROFILE ANTHROPIC_IDENTITY_TOKEN ANTHROPIC_IDENTITY_TOKEN_FILE ANTHROPIC_FEDERATION_RULE_ID && ANTHROPIC_BASE_URL=http://127.0.0.1:9 CLASSIFIER=model MODEL_ARTIFACT_DIR=artifacts/ens2-siglip2-dinov2-s13 SNAP311_ENV=/nonexistent/snap311-api-runs-without-a-key.env .venv/bin/python -m uvicorn serve.app:app --host "$IP" --port 8001
```
- If the address is empty, the command stops without a message instead of starting, so the API is never bound to every interface.
- If macOS asks whether Python may accept incoming connections, allow it. macOS remembers that choice; you can remove it later in System Settings, Network, Firewall, Options. For §3a it may ask the same about Node (Expo).
- This loads a second copy of the model. If memory is tight, ask Claude to stop the shared API first.

Check it from the Mac in a second terminal tab:
```bash
curl -s "http://$(ipconfig getifaddr en0):8001/health"
```
`model_version` should be `ens2-siglip2-dinov2-s13` and `report_ready` should be `false`.

## 3. Start Expo
### 3a. iPhone or Android on the same Wi-Fi
The API address is passed for this run only, so `mobile/.env` stays as it is:
```bash
cd /Users/dhruvsood/snap311/mobile && EXPO_PUBLIC_API_BASE_URL="http://$(ipconfig getifaddr en0):8001" npx expo start --lan --clear
```
Scan the QR code: on iPhone with the Camera app, on Android from inside Expo Go. `--clear` matters, because `EXPO_PUBLIC_` values are baked in when the bundle is built.

### 3b. Android over USB (the API isn't exposed on Wi-Fi)
With USB debugging on, the `adb reverse` commands below let the phone reach the Mac's own `127.0.0.1`. The shared API on port 8000 is keyless too (its launch config points `SNAP311_ENV` at a missing file, `docs/RELEASE.md`), but Claude's sessions own it and may restart it while you test. Instead of §2, start the same keyless copy bound to `127.0.0.1`:
```bash
cd /Users/dhruvsood/snap311 && unset ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN ANTHROPIC_PROFILE ANTHROPIC_IDENTITY_TOKEN ANTHROPIC_IDENTITY_TOKEN_FILE ANTHROPIC_FEDERATION_RULE_ID && ANTHROPIC_BASE_URL=http://127.0.0.1:9 CLASSIFIER=model MODEL_ARTIFACT_DIR=artifacts/ens2-siglip2-dinov2-s13 SNAP311_ENV=/nonexistent/snap311-api-runs-without-a-key.env .venv/bin/python -m uvicorn serve.app:app --host 127.0.0.1 --port 8001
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
cd /Users/dhruvsood/snap311/mobile && EXPO_PUBLIC_API_BASE_URL="http://127.0.0.1:8001" npx expo start --localhost --clear
```
If Expo picks a port other than 8081, run the first `adb reverse` again with that port. Then press `a` in the Expo terminal to open the app in Expo Go on the phone.

## 4. What to check
Take screenshots on the phone as you go. Note the phone model and OS version.

1. **Permissions:** the first Take photo asks for the camera, and the first location fix asks for location. Allow both. Note whether the camera opens on the first tap after you allow it. It once needed a second tap (`docs/STATUS.md`, Next). Since #101, Take photo should show a spinner from the tap until the camera opens; note whether it does. On iPhone, do one run with Precise Location off too (Settings, Expo Go, Location), and note what the location line shows.
2. **Camera:** take a photo of a real street problem. The thumbnail shows on the capture screen.
3. **Location:** the line under the photo shows an address or coordinates, a ± accuracy and "your location". The chip on the photo reads GPS.
4. **Gallery with location:** choose a photo that has location data. The line says "from the photo" and the chip reads EXIF. On Android, the emulator showed that a library photo uses the phone's location, not the photo's own GPS (`docs/STATUS.md`, Known limitations). A real phone's picker may differ, so note which chip you get. If it reads GPS, with the note "This photo's location couldn't be read" (#68), the limitation holds. That isn't a mistake in these steps.
5. **Typed address:** tap Change next to the location (not the one next to the language), type another San Francisco address and pick the match. The line says "address you entered" and the chip reads Address. If the address isn't found in San Francisco, the list offers "… · not found in SF, send as text"; tapping it sends the address as text, with no chip.
6. **Note** (only once #46 is merged and `/Users/dhruvsood/snap311` has pulled it; skip it before that): type a note containing `%20`, for example `see https://example.org/a%20b`. After Identify, *Copy details for the city* should paste it back unchanged. Before #46 it came back with a space.
7. **Identify:** the steps run (Photo prepared, Image model, then the result). The header shows your photo, and the category, agency and confidence look plausible. No "MOCK DATA" label appears under the title.
8. **Low confidence:** try a non-street photo, for example a coffee cup, and note whether the app asks you to choose the category or gives a confident answer. The model only knows the 17 categories, and without a key Claude can't mark a photo as not a city issue.
9. **City context:** nearby open reports and typical fix times load, or the screen says plainly that they were skipped.
10. **Report:** if the screen asks whether this is the same issue as a nearby report, answer it (or tick *File without the check*) first: *Write my report* stays disabled until then. Tap *Write my report*. With the keyless API you should see "COULDN'T WRITE THE REPORT" and "The report writer isn't available right now.", with *Copy details for the city* and *Open sf311.org* still there. That is the expected result here. Nothing reaches Anthropic, because the API has no Anthropic credentials and its Anthropic address points at a closed local port. *Open sf311.org* only opens the city's site: don't submit anything there.
11. **Map tab:** the map loads and nearby pins merge into area rings when zoomed out. *+1 this report* (*Same issue? +1* on a single pin) on a seeded demo pin shows "+1 added once on this map" (or N times) on its card. A +1 is a permanent write to the shared map, so do it once.
12. **Android only:** hardware back while the model is still running returns to the capture screen without a crash. Then, on the Map, open a place card, tap *Report it too*, and press back on the Report tab. On the emulator this leaves the app instead of returning to the Map, which the final gate kept as intended (`docs/STATUS.md`, Known accessibility gaps). Note what the phone does.
13. **Screen reader:** turn on VoiceOver (iPhone: Settings, Accessibility, VoiceOver) or TalkBack (Android: Settings, Accessibility, TalkBack). Then check these:
    - Identify a photo, and the result is spoken.
    - Then the duplicate check is spoken once, for example "1 open report within 75 m. Say whether yours is the same issue." or "No open reports within 75 m." If the check fails, "Duplicate check failed. Retry the check, or tick the box to file without it." is spoken once (#91).
    - On Android, note the order: the category and agency should be heard in full before the duplicate check. React Native ignores queueing on Android, and in mock mode the check arrived about 400 ms after the result was announced, so it may cut the result off (#91). On iPhone the two are queued.
    - Tap *Write my report*, and the "couldn't write the report" message is spoken.
    - Swipe through the result screen, and the section titles are read as headings.
    - Swipe to the tab bar, and each tab is announced with a role and whether it is selected. On iPhone, #89 makes each tab a button inside a tab bar, so expect "Report, button, selected" or similar; note whether VoiceOver also says "tab, 1 of 3". On the Android emulator TalkBack read "selected, REPORT, Tab" (`docs/evidence/a11y/talkback-2026-12-04/talkback-pass.md`).
    - On the Map tab, the pins are read by name. Switch to List, and each place is read by name too.
    - **iPhone only, report-language voices (#92):** tap Change next to the language and swipe through the chips. 中文, Русский, Español and Tiếng Việt should each be read in that language's voice; iOS may need to download the voice first. Note whether Filipino (`fil`) gets a Filipino voice or the English one. Note too whether a chip's "radio button, unchecked" is read in the chip's voice.
    - **Language names (#95):** pick 中文. The Report screen's language row now reads "Report in Simplified Chinese", in the same voice as the rest of the English text.
    - As you go, note any announcement that is cut off when the screen changes, and where focus lands after a tap that removes the button you tapped: choosing a report language, *Something else* and *Use this category* (`docs/STATUS.md`, Known accessibility gaps, Focus).
    On the Android emulator TalkBack spoke the result and read the section titles as headings (`docs/STATUS.md`, the TalkBack pass), and after #72 it read the pins and the list rows by name. The "couldn't write the report" message and the duplicate check haven't been checked with a screen reader. VoiceOver hasn't been checked on any device, so on iPhone this step matters most. TalkBack reads every language with the device's voice, because the language tags work on iPhone only. Turn the screen reader off afterwards.
14. **Largest text:** set the largest text size (iPhone: Settings, Accessibility, Display & Text Size, Larger Text, with Larger Accessibility Sizes on; Android: Settings, Display, Font size). On the Map, open a place with several reports. The card's title and Close stay on screen and the rest scrolls (#74). "LOCATION" may break across two lines; that is known. Since #96 buttons, including *Call 911*, tabs and title bars grow to 200% with the text too: on Report, Result and the Map, check that button labels wrap instead of being cut off, that the title bar's title wraps beside the time, and that the language chips go two or one to a row. With a real 911 report at this size in landscape, a small scroll shows the whole *Call 911* button; that is known. Set the text size back afterwards.
15. **Landscape:** turn the phone sideways. Since #77 the app follows the device orientation. It was checked in landscape only in the iOS Simulator (`docs/evidence/a11y/orientation/`). Check these:
    - Report, Result, Map and About each lay out and scroll, and nothing sits under the camera cutout or the Dynamic Island.
    - On the Map, tap a pin. Pin taps didn't register in the Simulator during #77's check, in either orientation, so tap one here in landscape. List mode should open the same card.
    - **Android:** the four screens, Take photo and the system photo picker, all in landscape. Then set the largest font size and look at Result and the Map again.
    - **iPhone on iOS 18 or earlier:** on Result, swipe in from the left edge to go back. iOS 26 goes back with a swipe from anywhere, so the Simulator couldn't check the edge swipe.
    - At the largest text size, the Map's summary takes about half the screen and an open place card shows about two lines at a time. That is known (`docs/STATUS.md`, Known accessibility gaps).
    Turn back to portrait afterwards, and check that the screen you're on still looks right.

A real Claude report on the phone spends credit. Do it only as a separate, agreed step, on a temporary keyed instance that is stopped right after, as on Nov 27 (`docs/STATUS.md`). If Claude flags that report as a possible emergency and VoiceOver is on, check that focus lands on "This looks dangerous. Call 911." with the card on screen, and note whether "Possible emergency" is heard (#76). If that report is in 中文 or Русский and VoiceOver is on, check that its title, description and next steps are read in that language's voice (#92).

## 5. After
- Stop the §2 or §3b API and Expo with Ctrl-C. For §3b, also run `~/Library/Android/sdk/platform-tools/adb reverse --remove-all`.
- Send Claude the phone model, OS version, the checklist results and anything that looked wrong. Claude records them in `docs/STATUS.md` and the README's known limits, and opens fix PRs.
