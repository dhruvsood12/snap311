# California gate device evidence (PR #210)

The PNGs were re-encoded to fit the evidence budget (an adaptive 256-colour palette at the same 640 px width; 5.4 MB to 2.6 MB).

Eleven of the largest PNGs (the five iOS address shots and six iOS Result shots) were then re-encoded to 128 colours to fit the evidence budget, at the same 640 px width; the folder went from 4,078,011 to 3,775,472 bytes, this README included.

## Heads, and what changed since each shot

| Shots | Taken at | Changed since, in the app |
|---|---|---|
| iOS Result (`ios-result-*`), `ios-address-confirm-ax5-light.png`, `ios-titlebar-ax5-light.png` | f1ef2a3 | The SD "Illegal Dumping / Illegal Dumping" line now reads "Illegal Dumping" (the exact "X / X" collapse, 8cf5da3). A label with several pack types now lists them all (round 7), so SD graffiti would read "Graffiti - Public or Graffiti - Private"; the LA and SD labels shown here have one type. The question and its buttons are unchanged. |
| iOS address retake (`ios-address-sacramento-light.png`, `ios-address-castro-light.png`, `ios-address-sacramento-apt-light.png`), then `ios-address-r10-qqqq-light.png` | 226a12d, then 003a743 | Retaken at 226a12d; see the rows below. Rounds 9 and 10 changed the address rules; the Qqqq row was retaken at 003a743. |
| Android (`android-*`) | d0b5515 | Same changes as above. The LA and SD labels shown have one pack type, so their Result text is unchanged. |

The iOS Result set was re-encoded at d0b5515, the Android set was added at f2be31c and the iOS address retakes at a108a23. The four iOS address shots were retaken at 226a12d.

Round 9 (after every shot) puts each request type in curly quotes and drops the pack's trailing match notes (design's separator rule); design asked for no new shot. The server-side render tests and source pins in `mobile/scripts/cityfiling.test.mjs` cover the other Result states (pending, a /context body with no jurisdiction, a 503 not yet), and the device shot (`ios-result-la-no-jurisdiction-light*.png`) covers an LA Result against the keyless API harness, where /context has no jurisdiction (no boundary file) and the city hosts are unreachable.

**Focus order is a manual RC item.** The TalkBack shot shows focus on the address field after "No"; no shot shows focus moving to the question, and the spoken order could not be read on the emulator.

## iOS

Head the shots were taken at: f1ef2a32dc7a5f6825ada94f4aa562c30ba64634 (feat/v2-ca-gate).

Device: iPhone 17 Pro Simulator (F9C88BAE), iOS 26.3, Expo Go 58.0.7. Modes: light and dark. Text sizes: default (content size large) and AX5 (accessibility-extra-extra-extra-large). App: mobile/ (Expo SDK 58) in Expo Go, served by a private Metro on port 8092 started from the worktree's mobile/ with `CI=1 EXPO_PUBLIC_API_BASE_URL= EXPO_PUBLIC_CONVEX_URL= ./node_modules/.bin/expo start --port 8092 --offline`. Mock mode: every Result shot carries the "Mock data: no model or Claude call" badge; no model, Claude, city or Convex call.

### Recipe
- Simulator location set with `xcrun simctl location <udid> set <lat>,<lng>`: LA City Hall 34.0537,-118.2428, SD City Hall 32.7157,-117.1611.
- Report, Choose photo (a library photo), Identify. The photo had no readable location, so the app used the phone's (200 N Spring St for LA, 321 Broadway for SD). The below-floor guess "Dumped garbage or debris" was picked and confirmed with "Use this category".
- Appearance with `xcrun simctl ui <udid> appearance light|dark`; text size with `xcrun simctl ui <udid> content_size large|accessibility-extra-extra-extra-large`. Shots with `xcrun simctl io <udid> screenshot`, scaled to 640 px wide with `sips`.
- At AX5 the service line sits at the bottom edge of the first frame, so a second frame was scrolled until the line is fully visible (`-2` files).
- Address check: Change the location, select all, type the text. The "Qqqq Zzzz 9999" text alone does not reach the not-found row (see below); "Qqqq Zzzz 9999, 0000" does.

### Shots
| File | What it proves |
|---|---|
| ios-result-la-light-default.png, ios-result-la-dark-default.png | Row 19, LA: "MyLA311 lists this as Illegal Dumping Item Pickup." under Los Angeles / Cleanliness. No department code, no San Francisco wording. |
| ios-result-la-light-ax5.png, ios-result-la-dark-ax5.png | Same at AX5, first frame (service line cut off at the bottom edge). Row 15: TitleBar time on its own line under the title. |
| ios-result-la-light-ax5-2.png, ios-result-la-dark-ax5-2.png | Row 19, LA, AX5, scrolled: the full service line. |
| ios-result-sd-light-default.png, ios-result-sd-dark-default.png | Row 19, SD: "Get It Done lists this as Illegal Dumping / Illegal Dumping." under San Diego / Cleanliness. No department code, no San Francisco wording. The slash value is verbatim from the pack. |
| ios-result-sd-light-ax5.png, ios-result-sd-dark-ax5.png | Same at AX5, first frame. Row 15 again. |
| ios-result-sd-light-ax5-2.png, ios-result-sd-dark-ax5-2.png | Row 19, SD, AX5, scrolled: the full service line. |
| ios-result-la-no-jurisdiction-light.png, ios-result-la-no-jurisdiction-light-2.png | Taken at 1c0cabc7885b869c6ed1dffc0b190c1973b9d63f: LA Result against the keyless API harness (city hosts unreachable, no boundary file, so /context has no jurisdiction): bundled LA routing, no SF data. Observed: "Dumped garbage or debris" (Your pick), "Routed to", "Los Angeles", "Cleanliness", "MyLA311 lists this as “Illegal Dumping Item Pickup”."; the nearby row shows "Duplicate check failed", "Retry check", "Couldn't check for open reports nearby. Neighbors may already have reported this."; the scrolled frame adds "Copy details for the city" and "Open MyLA311". No fix-time row and no San Francisco text or SF count on the Result. Phone location 34.0537,-118.2428 (200 N Spring St); the Report screen's own header, before the Result, read "Fixline SF". 64 colours at 640 px. |
| ios-address-confirm-ax5-light.png | Row 6 (#207 review item): the "Is this address in San Francisco?" question with both buttons, "Yes, it's in San Francisco" and "No, change the address", at AX5, light. Reached with "Qqqq Zzzz 9999, 0000" and the not-found row. |
| ios-address-r10-qqqq-light.png | Row 6, shots at 003a743. "Qqqq Zzzz 9999" (no comma), Expo Go location revoked, light, default size, Report > Choose photo (cracked sidewalk, no location) > Street address field. The rows showed no address row and no "use as typed" row. The only line under the field read "Fixline couldn't find Qqqq Zzzz 9999 in San Francisco, Los Angeles or San Diego. Check the spelling, or add the city." Read again after 8 more seconds, unchanged. The iOS geocoder answered this text outside the three cities, so under L-b this is the unplaced line, as designed (traced at 4f07c7a). Removed: ios-address-qqqq-light.png (the 226a12d shot this supersedes). The photo band was cropped out of both r10 shots (64 colours, 640 px wide) to fit the folder budget. |
| ios-address-r10-100-n-los-angeles-st-light.png | Row 6, shots at 003a743. "100 N Los Angeles St", same photo and setup. One row below the field, "100 N Los Angeles St, Los Angeles" (the city in grey), and no San Francisco row. This matches the expectation of an LA row. |
| ios-address-sacramento-light.png | Row 6, taken at 226a12d20fbac7e3e0467d2770bc78f803c54ba2. "2000 Sacramento St": two rows, "2000 Sacramento St, San Francisco" and "2000 Sacramento St, Los Angeles". Same as the earlier retake (SF and LA); the SF-only expectation is not met. Recorded as seen, not retaken. |
| ios-address-castro-light.png | Row 6, taken at 226a12d20fbac7e3e0467d2770bc78f803c54ba2. "2 Castro St": one row, "2 Castro St, San Francisco". Expected result. |
| ios-address-sacramento-apt-light.png | M2, taken at 226a12d20fbac7e3e0467d2770bc78f803c54ba2. "1200 Sacramento St, Apt 3": one row, "1200 Sacramento St, Apt 3, San Francisco". Expected result; the unit suffix no longer blocks the match. |
| ios-titlebar-ax5-light.png | Row 15: the TitleBar at AX5, light, a crop of the top of ios-result-la-light-ax5.png: the time "20 Dec, 03:22" sits on its own line under "Step 2 of 2", indented past the Back tile. |

The Result photo is a library test photo (a pothole); the addresses shown are public City Hall area streets.

### Check 4 (location permission for Expo Go denied)
Permission revoked with `xcrun simctl privacy <udid> revoke location host.exp.Exponent`. Typed in address entry, with the phone's own geocoder, no other network call:
- "2 Castro St": one row, "2 Castro St, San Francisco". A San Francisco row does appear.
- "2000 Sacramento St": two rows, "2000 Sacramento St, San Francisco" and "2000 Sacramento St, Los Angeles".
- Also seen: "Qqqq Zzzz 9999, Wwww" (a comma, so the as-typed answer is used) shows "Qqqq Zzzz 9999, Wwww is outside the cities Fixline covers. Fixline works in San Francisco, Los Angeles and San Diego, so enter an address in one of them."

Retake (Dec 20, at b874a5ca, after the fallback-point fix, location revoked): "Qqqq Zzzz 9999" gives the outside message and no city rows; "2 Castro St" gives the San Francisco row; "2000 Sacramento St" still gives both the San Francisco and the Los Angeles rows. The simulator was booted for the retake (it was shut down); appearance light and content size large were unchanged, and Expo Go location was granted again at the end.

### Settings: recorded originals and restored values
The simulator was shut down at the start, so I booted it. Originals read after boot: appearance light, content size large, simulated location unset. Expo Go's location permission could not be read; the app used the phone location without a prompt, so I restored it with `grant`. Restored: light, large, location cleared, Expo Go location granted, Expo Go terminated, Metro stopped, simulator shut down.

Map opening frame: not reachable in mock mode (the live map isn't available); RC connected-run item.

## Android

Head the shots were taken at: d0b5515fd09f56d124dce5634afb716fa21b0f4a (feat/v2-ca-gate).

Device: AVD fixline_pixel (Pixel 7 profile), Android 16 (API level 36), headless, Expo Go (host.exp.exponent). Modes: light and dark. Text sizes: default (font_scale 1.0) and 2.0 (Android's AX5 equivalent, "ax2" in the file names). Mock mode: private Metro on port 8092 started from the worktree's mobile/ with `CI=1 EXPO_PUBLIC_API_BASE_URL= EXPO_PUBLIC_CONVEX_URL= ./node_modules/.bin/expo start --port 8092 --offline`; every Result shot carries the "Mock data: no model or Claude call" badge. The app was opened with `adb shell am start -a android.intent.action.VIEW -d exp://10.0.2.2:8092`.

### Recipe
- Phone location with `adb emu geo fix <lng> <lat>` (longitude first): LA City Hall -118.2428 34.0537, SD City Hall -117.1611 32.7157. Expo Go's location permission was granted for the Result shots.
- Report, Choose photo (a library test photo of a cracked sidewalk), then BACK on the Google "Location Accuracy" system dialog (not "Turn on", so no system setting changed), then Identify. The photo has no location, so the app used the phone's (200 North Spring Street for LA, 326 Broadway for SD). The mock's confident result "Pothole or street pavement damage" is shown, not the below-floor guess used on iOS.
- Night mode with `adb shell cmd uimode night yes|no`; text size with `adb shell settings put system font_scale 2.0`. A font scale change restarts the app, so the 2.0 flow was repeated. Shots with `adb exec-out screencap -p`, scaled to 540 px wide and quantized to an adaptive palette with PIL (96 colours).
- At 2.0 the service line is fully visible in the first frame on Android, so no scrolled frame was needed; `android-result-sd-dark-ax2-2.png` is one scrolled frame kept anyway.
- The Expo Go gear floats top right on every shot; it is Expo Go, not the app.

### Shots
| File | What it proves |
|---|---|
| android-result-la-light-default.png, android-result-la-dark-default.png | Row 19, LA: "MyLA311 lists this as Street Pavement Issues." under Los Angeles / Streets and sidewalks. No department code, no San Francisco wording. |
| android-result-la-light-ax2.png, android-result-la-dark-ax2.png | Same at font scale 2.0. Row 15: the time "20 Dec, 04:06" sits on its own line under "Step 2 of 2" at this size. |
| android-result-sd-light-default.png, android-result-sd-dark-default.png | Row 19, SD: "Get It Done lists this as Pothole." under San Diego / Streets and sidewalks. No department code, no San Francisco wording. |
| android-result-sd-light-ax2.png, android-result-sd-dark-ax2.png | Same at 2.0. Row 15 again. |
| android-result-sd-dark-ax2-2.png | SD, dark, 2.0, scrolled: the service line and the action buttons. |
| android-address-confirm-ax2-light.png | Row 6 (#207 review item): "Is this address in San Francisco?" with both buttons, "Yes, it's in San Francisco" and "No, change the address", at 2.0, light. Reached with "Qqqq Zzzz 9999, 0000" (the comma variant, as on iOS) and the not-found row. |
| android-talkback-after-no-ax2-light.png | Check 4: after activating "No, change the address" with TalkBack on. The green focus box is on the address field, the text is kept, and the refusal line "Outside San Francisco, Fixline needs an address it can find. Check the spelling, or add the city." shows. |

The addresses shown are public City Hall area streets.

### Check 3 (location permission for Expo Go revoked)
Permission revoked with `adb shell pm revoke host.exp.exponent android.permission.ACCESS_FINE_LOCATION` and ACCESS_COARSE_LOCATION. The app then shows "No location yet ... location access is off." Typed in the address entry; the emulator's own geocoder, no other network call:
- "2 Castro St": one row, "2 Castro St, not found, use as typed". No San Francisco row.
- "2000 Sacramento St": one row, "2000 Sacramento St, not found, use as typed". No San Francisco or Los Angeles row.
- "Qqqq Zzzz 9999" (no comma): it now reaches the not-found row ("Qqqq Zzzz 9999, not found, use as typed"), as the fallback-point fix intends. On iOS it did not.
- The emulator's geocoder returned nothing for these public addresses, so the SF and LA address rows seen on iOS are not reproducible on this emulator. That is a device limit, not a finding about the app; the real-phone check stays a manual item. (With location granted, the junk text "Qqqq Zzzz 9999, 0000" also produced only the not-found row.)

### Check 4 (TalkBack)
TalkBack is installed (com.google.android.marvin.talkback). Enabled with `settings put secure enabled_accessibility_services com.google.android.marvin.talkback/com.google.android.marvin.talkback.TalkBackService` and `accessibility_enabled 1`. On the confirm question the focus box was already on the address field. One tap selected "No, change the address" and a double tap activated it: the refusal line appeared, the text was kept, and the focus box stayed on the address field (screenshot above). Spoken order: `adb logcat` only showed "TalkBack on" and "Street address" (TTS not ready at that point), nothing for the later announcements. Speech order not verifiable here; manual check.

### Map opening frame
Map opening frame: not reachable in mock mode; RC connected-run item.

### Settings: recorded originals and restored values
Originals read after the first boot: font_scale 1.0, night mode no, enabled_accessibility_services unset (null), accessibility_enabled 0, Expo Go location permissions (fine and coarse) not granted. Restored: font_scale 1.0, night no, the TalkBack service setting deleted and accessibility_enabled 0, both location permissions revoked, Expo Go stopped, Metro stopped, emulator killed. The emulator crashed once on a snapshot boot (a Google Play services and system "not responding" cascade, then a crash), so it was restarted headless; the Result shots at 2.0 and the address checks come from the restarted session.
