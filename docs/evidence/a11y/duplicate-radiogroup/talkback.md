# Duplicate choices as a radio group: TalkBack, 2026-12-10

- **Build:** branch `fix/mobile-duplicate-radiogroup` at bf1fb10, served by Metro on 8089 in Expo Go, mock mode.
- **Device:** fixline_talkback (emulator-5560), Android API 36.
- **Speech:** taken from TalkBack's VERBOSE log. "Completed" means the utterance finished without being cut off.
- **Gestures:**
  - The tested controls were reached with real TalkBack touch and double-tap, sent as emulator touchscreen events.
  - Setup used plain `input tap`: the library photo, Google's "Location Accuracy" dialog ("No thanks"), Identify, the category picker, and the language list.
  - The view-tree dumps (`uiautomator`) were taken with TalkBack off.
- **"Same issue · add mine":** touch-explored only, never activated.
- **Afterwards:** TalkBack is off, the log level is ERROR, the reverse is removed, the font scale is 1.0, and the emulator is shut down.

| Check | Observed | Result |
|---|---|---|
| Duplicate choices in the view tree | Both choices are `android.widget.RadioButton`, checkable. They sit in one `android.view.View`, which is RN's class for the `radiogroup` role, and that View bounds exactly the two. | pass |
| Touch "Different · file anyway" | "not checked. Different · file anyway. Radio button", then "Double-tap to toggle" | pass |
| Double-tap it | "checked" (completed), and "Write my report" becomes available | pass |
| Touch "Same issue · add mine" | "not checked. Same issue · add mine. Radio button" | pass |
| Touch "Different · file anyway" again | "checked. Different · file anyway. Radio button" | pass |
| Language chips in the view tree (bf1fb10) | With `collapsable={false}`, one View bounds exactly the six chips. Each chip is a RadioButton, and English is checked. With the prop removed in the working tree (Fast Refresh, then restored with git), the chips sit directly in the screen's ViewGroup (17 children), so the group and its role are gone. | pass |
| Choose photo, phone outside San Francisco (the Report tab focus timer) | Focus on "Finding the location…", then "Photo added." (completed). Then focus moves to "OUTSIDE SAN FRANCISCO. Heading" (completed), with the note after it. The warning's focus move cut off TalkBack's own window focus on "Fixline SF". | pass |

- **No count:** moving between the two radios, TalkBack reads each one's checked state and role, but not "1 of 2" or the group.
- **"Use my location instead", with the Location Accuracy dialog:** "Finding the location…" was not focused on this branch.
  - The baseline did the same: index.tsx from ea3c022, the same path, the same session. The dialog pauses Expo Go before the 250 ms focus step.
  - Both builds then focus "1 Doctor Carlton B Goodlett Place (±5 m) · your location" (completed) once the fix lands.
  - The #108 run heard "Finding the location…" before the dialog. This step depends on timing (host load was 10 to 30 during this run) and is not changed by this branch.

Screenshots: `android-talkback-01-same-issue-not-checked.jpg` (focus on "Same issue", "Different" selected), `android-talkback-02-different-checked.jpg`, and `android-talkback-03-outside-heading-focus.jpg`.
