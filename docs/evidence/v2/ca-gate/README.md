# California gate device evidence (PR #210)

The PNGs were re-encoded to fit the evidence budget (an adaptive 256-colour palette at the same 640 px width; 5.4 MB to 2.6 MB).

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
| ios-address-confirm-ax5-light.png | Row 6 (#207 review item): the "Is this address in San Francisco?" question with both buttons, "Yes, it's in San Francisco" and "No, change the address", at AX5, light. Reached with "Qqqq Zzzz 9999, 0000" and the not-found row. |
| ios-address-qqqq-rows-ax5-light.png | Row 6: "Qqqq Zzzz 9999" with no comma. The phone's geocoder resolves it through the suffix tries, so the app offers "Qqqq Zzzz 9999, Los Angeles" and "Qqqq Zzzz 9999, San Diego" rows and no not-found row. No San Francisco row. |
| ios-titlebar-ax5-light.png | Row 15: the TitleBar at AX5, light, a crop of the top of ios-result-la-light-ax5.png: the time "20 Dec, 03:22" sits on its own line under "Step 2 of 2", indented past the Back tile. |

The Result photo is a library test photo (a pothole); the addresses shown are public City Hall area streets.

### Check 4 (location permission for Expo Go denied)
Permission revoked with `xcrun simctl privacy <udid> revoke location host.exp.Exponent`. Typed in address entry, with the phone's own geocoder, no other network call:
- "2 Castro St": one row, "2 Castro St, San Francisco". A San Francisco row does appear.
- "2000 Sacramento St": two rows, "2000 Sacramento St, San Francisco" and "2000 Sacramento St, Los Angeles".
- Also seen: "Qqqq Zzzz 9999, Wwww" (a comma, so the as-typed answer is used) shows "Qqqq Zzzz 9999, Wwww is outside the cities Fixline covers. Fixline works in San Francisco, Los Angeles and San Diego, so enter an address in one of them."

### Settings: recorded originals and restored values
The simulator was shut down at the start, so I booted it. Originals read after boot: appearance light, content size large, simulated location unset. Expo Go's location permission could not be read; the app used the phone location without a prompt, so I restored it with `grant`. Restored: light, large, location cleared, Expo Go location granted, Expo Go terminated, Metro stopped, simulator shut down.

Map opening frame: not reachable in mock mode (the live map isn't available); RC connected-run item.

## Android

pending (separate session)
