# Report tab photo focus and location warnings: TalkBack, 2026-12-09

- **Build:** branch `fix/mobile-gate-a11y-nits` at 324bca9, served by Metro on 8088 in Expo Go, mock mode.
- **Device:** fixline_talkback (emulator-5560), Android API 36.
- **Speech:** from TalkBack's VERBOSE log. "Said" lines are the `Speaking fragment` text sent to text-to-speech. "Completed" means its `utterance completed` came back true, so it wasn't cut off. No audio was recorded.
- **Gestures:**
  - "Choose photo", "Retake" and the Retake alert's buttons were reached with real TalkBack touch and double-tap, sent as emulator touchscreen events.
  - Picking the library photo, the camera's shutter and accept, and Google's "Location Accuracy" dialog ("No thanks" each time) used plain `input tap`, which bypasses TalkBack.
- **Location:** `adb emu geo fix`. A library photo on Android has no EXIF location, so the phone's location is used. For "location off", Expo Go's location permission was revoked with "don't ask again", then restored to granted.
- **Afterwards:**
  - TalkBack is off and the log level is back to ERROR.
  - The reverse is removed and the font scale is 1.0.
  - Location permission is granted, as before.
  - The emulator is shut down.

| Flow | Heard, in order | Result |
|---|---|---|
| Choose photo, phone in San Francisco | "Finding the location…" (completed), "Photo added." (completed), "Expo Go" and "Fixline SF, Heading" as the dialog closed, then focus on "1 Doctor Carlton B Goodlett Place (±5 m) · your location" (completed), then "This photo's location couldn't be read, so Fixline used your phone's. If you took the photo somewhere else, change the location." (completed) | pass: focus follows the photo to the location line, and the phone-location note is still said |
| Retake, then Choose photo, phone in Oakland | "Photo added." (completed). TalkBack restored focus to "Retake, Button" as the dialog closed. Then the app's focus move: "OUTSIDE SAN FRANCISCO, Heading" (completed), then "This photo's location couldn't be read, and your phone is outside San Francisco. Fixline routes San Francisco 311 reports only, so enter a San Francisco address." (completed), once | pass (gate 7): focus is on the heading and the note is said once, not read and then spoken again |
| Choose photo, location access off | "Photo added." (completed), then "Location access is off. Type the street address instead." (completed). Focus stayed on "Fixline SF, Heading". | speech pass, focus not moved; see below |
| Retake, then Take photo (camera), phone in San Francisco | "Photo added." (completed), then focus on "1 Doctor Carlton B Goodlett Place (±5 m) · your location" (completed). No phone-location note, which is right for a camera photo. | pass |

## Location access off: why focus stayed at the top

- With location access denied, the permission controller briefly opened and closed a window at 14:38:17.6.
- TalkBack then put initial focus on the first focusable node ("Fixline SF, Heading", `SCREEN_STATE_CHANGE`, `FIRST_FOCUSABLE_NODE`).
- 200 ms later it dropped the app's focus event for "NO LOCATION YET" ("Drop event after window state change"). That's the same TalkBack behaviour run A of the Report tab focus pass recorded.
- The speech still gives both lines in full. Focus lands on the screen's first heading, not on nothing.
- A later retry could move it, but would read the kicker twice whenever the first call works, so this PR leaves it.

## iOS Simulator, AX5

`ios-ax5-evidence-mark.jpg`: iPhone 17 Pro Simulator at accessibility-extra-extra-extra-large, mock Result for "Blocked sidewalk", with main's evidence styles. The cross-check row shows "…" whole, so the cut in `chrome-text-200/ax5-p-result-signals.jpg` was fixed when A3 stacked the evidence labels.
