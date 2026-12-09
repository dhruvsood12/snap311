# Result focus: TalkBack pass, 2026-12-08

- **Build:** branch `fix/mobile-result-focus` at 12a9ed4, which includes main at 5db0fe9. It ran in the Android dev build (`com.anonymous.snap311`, with #103's native LocaleA11y module), served by Metro on 8085, in mock mode.
- **Device:** fixline_talkback (emulator-5560), Android API 36, TalkBack 16.0.0.738667889.
- **Speech:** from TalkBack's VERBOSE log. "Heard" lines are the `Speaking fragment` text sent to text-to-speech. No audio was recorded.
- **Gestures:** real TalkBack touch, double-tap and swipe, sent as emulator touchscreen events.
  - Setup steps used plain `input tap` with TalkBack off: choosing the photo, Google's "Location Accuracy" dialog (declined), and the steps before flow 8.
  - Flow 8's Back was a key event.
- **Afterwards:** TalkBack is off, the log level is back to ERROR, the dev app's packager host is 10.0.2.2:8085, and the emulator is shut down.

| Flow | Heard, in order | Result |
|---|---|---|
| Identify; the mock model isn't sure | First "Back. New report · 2 / 2", TalkBack's own first focus as the screen opened. Then "What is this?, Heading", after the app's focus event. Then "The model isn't sure. Choose the closest category." | pass |
| Pick "Dumped garbage or debris", then "Use this category" | "Dumped garbage or debris, Heading", then "Checking open city reports within 75 m.", then "1 open report within 75 m. Choose Same issue or Different." | pass: the check's start was queued behind the focus move |
| "Change" next to "Why this route" | "What is this?, Heading" | pass |
| "Something else" | "Abandoned vehicle, Usually SFMTA", "not checked", "Radio button". The move came from the app's `TYPE_VIEW_FOCUSED` (`sourceAction=FOCUS_SYNCHRONIZATION`). | pass |
| "Cancel", with the full list open | "Dumped garbage or debris, Heading" | pass |
| "Different · file anyway", then "Write my report" | "Writing your report.", then "disabled" for the button, then "Mock report: Dumped garbage or debris, Heading", then "Your report is ready." | pass: see the next section |
| "Copy report" | "Copied", "Copied. Copy report", Android's "Text copied", then "Copy report" when the copied state ended | pass |
| "Write my report", then Back 0.5 s later, before the mock report came back | "Writing your report.", then "Fixline SF, Heading" on the Report tab. No "Your report is ready." in the next 6 s. | pass |

## The report title goes through LangText's native view

The report title is a `LangText` with a language. In this build `LocaleA11yView` renders, so the new `ref` is on that native view.
- The app's focus event landed on a node of class `android.widget.TextView` with the title text and `isHeading`. That is what `LocaleA11yView` reports when it has no role.
- The first spoken fragment of the title had `locale=en`, from the view's `LocaleSpan`. TalkBack's own fragments in this run are `en_US`.

## Rerun after the review fixes, at edb05b0

The review found that the `ref` on `LocaleA11yView` got Expo's wrapper component, not the host view. edb05b0 makes LangText pass on the wrapper's `getNativeRef()` instead, so the two flows that depend on it were heard again on the same device, build and Metro, with "Android Bundled" in Metro's log first.
- "Write my report" after "Different · file anyway": "Writing your report.", "disabled", "Mock report: Dumped garbage or debris, Heading", then "Your report is ready." The app's focus event landed on the title's `android.widget.TextView`, and its first fragment had `locale=en`. That matches the 12a9ed4 run, so focus still reaches the native view through the host ref. Pass.
- "Write my report", then Back 0.5 s later: "Writing your report.", then "Fixline SF, Heading". No "Your report is ready." in the next 6 s. Pass.

The other six flows weren't repeated: edb05b0 doesn't change how Result picks a focus target or when it speaks, only what LangText's ref holds and that queued speech is dropped on unmount.

## What the first runs found

The first three runs loaded the wrong JavaScript. The dev app's packager host was `10.0.2.2:8086`, a Metro serving main at D1 without this branch's changes, so those runs were discarded.
- In them, the app never moved focus: the abstain announcement was spoken with no "What is this?".
- "Something else" landed on "Abandoned vehicle" only because TalkBack restored focus to the node that replaced it (`RESTORED_LAST_FOCUS`).
- The host was set to 8085 and the cached bundle deleted. Metro's log then showed "Android Bundled", and every flow above ran on that bundle.

## Not heard

- Retry after a failed identification: the mock never fails.
- The 911 card: no mock category is an emergency.
- A report in another language.
- VoiceOver: the iOS Simulator can't run it.

## Screenshots

- `android-talkback-identify-focus-heading.jpg`: the focus box on "What is this?" after Identify.
- `android-talkback-use-category-focus-heading.jpg`: the focus box on the category heading after "Use this category".
- `android-talkback-change-focus-picker.jpg`: the focus box on "What is this?" after Change.
- `android-talkback-something-else-focus-first.jpg`: the focus box on "Abandoned vehicle" after "Something else".
- `android-talkback-report-title-focus.jpg`: the focus box on the report title after it was written.
- `android-talkback-copy-clipboard.jpg`: Android's clipboard preview of the copied report. By then the button had changed back to "Copy report".
