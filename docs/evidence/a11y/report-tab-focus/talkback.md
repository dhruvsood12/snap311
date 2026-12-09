# Report tab focus: TalkBack pass, 2026-12-08

- **Build:** branch `fix/mobile-report-tab-focus` at 783a9b0, served by Metro on 8084 in Expo Go, mock mode.
- **Device:** fixline_talkback (emulator-5560), Android API 36, TalkBack 16.0.0.738667889.
- **Speech:** from TalkBack's VERBOSE log. "Said" lines are the `Speaking fragment` text sent to text-to-speech. "Completed" means its `utterance completed` came back true, so it was not cut off. No audio was recorded.
- **Gestures:** real TalkBack touch and double-tap, sent as emulator touchscreen events. Picking the library photo and dismissing Google's "Location Accuracy" dialog used plain `input tap`, which bypasses TalkBack.
- **Location:** `adb emu geo fix`. A library photo on Android has no EXIF location, so the phone's location is used. The emulator asks to turn on Google Location Accuracy, which was declined each time, so the app's GPS-only fallback found the fix. For "location off", Expo Go's location permission was revoked with "don't ask again".
- **Afterwards:** TalkBack is off, the log level is back to ERROR, the permission is back to "ask", and the emulator is shut down.

| Flow | Heard, in order | Result |
|---|---|---|
| Location "Change" | "Street address", then "1 Doctor Carlton B Goodlett Place. Edit box. e.g. 3601 Lyon St for STREET ADDRESS" (completed), then "Showing English (US) (QWERTY)" | pass: the address field has focus |
| Address entry "Cancel" | "1 Doctor Carlton B Goodlett Place (±5 m) · your location" (completed), then "keyboard hidden" | pass: focus on the location row |
| "Use my location instead", location found | "Finding the location…" (completed), then "Expo Go" and "FIXLINE" as the Location Accuracy dialog closed, then "1 Doctor Carlton B Goodlett Place (±5 m) · your location" (completed) | pass |
| "Use my location instead", location off (run 1) | "Location access is off." (the focused note, completed), then "Location access is off. Type the street address instead." (completed) | pass |
| "Use my location instead", location off (run 2) | TalkBack first put focus back on the re-shown link ("Use my location instead", `RESTORED_LAST_FOCUS`), then "Location access is off." (completed), then "Location access is off. Type the street address instead." (completed) | pass |
| "Use my location instead", phone in Oakland | after the dialog: "Your phone is outside San Francisco. Fixline routes San Francisco 311 reports only, so enter a San Francisco address." (the focused note, completed). The same text was queued after it and TalkBack did not say it again. | pass |
| Report language: Change, then Español | "expanded", then "Español", then "Report in Spanish" (completed). A "FIXLINE" started as the chips closed and was cut off 40 ms later by the focus move. | pass |
| Photo chosen, location off (photo path, unchanged) | "Photo added.", then "Location access is off. Type the street address instead." | pass |

## What the first runs found

Two earlier location-off runs each lost part of the message:
- **Run A (722e187):**
  - The link unmounts while locating and comes back with the same label, so TalkBack restored focus to it (`initialFocusType=RESTORED_LAST_FOCUS`).
  - It then dropped the app's focus event for the note ("Drop event after window state change"), because React Native sends `setAccessibilityFocus` as `TYPE_VIEW_FOCUSED`.
  - Heard: "Use my location instead. Link", then "Type the street address instead.", without the reason.
- **Run B (8c9ed5f, before 783a9b0):**
  - The focus landed on the note, but the announcement was requested 60 ms before the focus speech, which flushed it.
  - Heard: only "Location access is off.".

So a warning is now spoken in full (8c9ed5f), 500 ms after the focus call (783a9b0).

## Screenshots

- `android-talkback-change-focus-field.jpg`: the focus box on the address field after Change.
- `android-talkback-cancel-focus-row.jpg`: after Cancel, focus is back on the location row.
- `android-talkback-denied-focus-note.jpg`: the focus box on "Location access is off." after the link.
- `android-talkback-outside-focus-note.jpg`: the focus box on the outside-San Francisco note after the link.
- `android-talkback-language-focus.jpg`: the focus box on "Report in Spanish" after choosing Español.

## Not heard

- An address resolving, or "send as text", in the address entry. Both take the same focus move to the location row as Cancel.
- The note-limit announcement.
- VoiceOver on iOS (the Simulator has no VoiceOver).
