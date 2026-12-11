# Result and Report focus follow-ups: TalkBack, 2026-12-10

- **Build:** branch `fix/mobile-result-focus-followups` at f37ab1b, served by Metro on 8089 in Expo Go, mock mode.
- **Device:** fixline_talkback (emulator-5560), Android API 36.
- **Speech:** from TalkBack's VERBOSE log. "Completed" means the utterance finished without being cut off.
- **Gestures:**
  - The tested controls were reached with real TalkBack touch and double-tap.
  - Setup used plain `input tap` with TalkBack off: Identify, the category picker, "Different · file anyway", scrolling, the library photo, and Google's Location Accuracy dialog ("No thanks").
- **Afterwards:** TalkBack is off, the log level is ERROR, the reverse is removed, the font scale is 1.0, and the emulator is shut down.

| Flow | Heard, in order | Result |
|---|---|---|
| Choose photo, phone in San Francisco (Report tab, move-tagged speech) | "Photo added." (completed), then focus on "1 Doctor Carlton B Goodlett Place (±5 m) · your location" (completed), then "This photo's location couldn't be read, so Fixline used your phone's. …" | pass |
| "Write my report", then "Change" 0.3 s later, so the 1.2 s mock report lands while the picker is open; then Cancel by TalkBack double-tap | "Cancel, Button", then focus on "Mock report: Blocked sidewalk, Heading" (completed), then "Your report is ready." (completed) | pass: the news waits for the picker to close and goes with the report title |
| "Copy report" by TalkBack double-tap | "Copied. Copy report" (the button's new name, completed), then Android's own clipboard notice "Text copied". No separate app "Copied". | pass: Android hears the app's "Copied" once |

- **Not app speech:** "Text copied" comes from Android's clipboard and is outside the app.
- **Unchanged by this branch:** when the button changes back after 2.5 s, TalkBack reads both the name ("Copy report") and the visible text ("COPY REPORT"), as it did before.
- **911:** mock mode can't produce a 911 report, so the single 911 focus move isn't shown here.
