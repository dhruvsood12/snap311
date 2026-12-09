# TalkBack speech: report-language tagging (3.1.2), Android

## Setup

- Emulator: Pixel 7 profile, Android 16 (google_apis arm64).
- Screen reader: TalkBack 16.0.0.738667889 with Google TTS, Spanish (Spain) voice installed.
- App: debug build of this branch, mock mode.
- Each line below is TalkBack's own `SpeechControllerImpl: Speaking fragment text=… locale=…` log line at VERBOSE level, i.e. the text and locale TalkBack sends to text-to-speech.
- Gestures were real TalkBack gestures sent as touchscreen events through the emulator console: touch to explore, swipe right, double-tap.

## Language chips (dev build, after this fix)

| Gesture | Spoken (fragments) |
|---|---|
| touch English | "not checked. " · "English" (en_US) · "Radio button" |
| touch Español | "checked. " · "Español" (en_US) · "Radio button" |
| touch 中文 | "not checked. " · "中文" (en_US) · "Radio button" |
| touch Filipino | "not checked. " · "Filipino" (en_US) · "Radio button" |
| touch Русский | "not checked. " · "Русский" (en_US) · "Radio button" |
| double-tap "Change the report language", then swipe right 4 times (中文 selected) | "expanded", then "not checked. English Radio button", "not checked. Español Radio button", "checked. 中文 Radio button", "not checked. Filipino Radio button" |
| double-tap 中文 | selects it: "Report in Simplified Chinese" |
| double-tap Español | selects it: "Report in Spanish" |

- Each chip is read once, with its name, its role and its checked state.
- Touch exploration reaches every chip. Before this fix, the overlay sat inside a `pointerEvents="none"` View, React Native dropped hover events there, and the touch landed on the ScrollView.
- A plain tap with TalkBack off still selects a chip (android-01).

## Report text (dev build, Spanish report, mock data)

| Gesture | Spoken |
|---|---|
| touch the title | "Mock report: Blocked sidewalk" (en_US) · "Heading" |
| swipe right | the description (en_US), then the next steps (en_US) |
| touch the description | the description (en_US) |

## Voice language: TalkBack overrides the tag

The span carries each chip's language (`es`, `zh-Hans`, …), but TalkBack speaks every fragment with the app window's locale:

- **en-US system:** every chip and the report text are spoken en_US. So is "Change the report language", which has no tag.
- **es-ES system (control run):** every chip, including "English" (tagged `en`), is spoken es_ES.

TalkBack's `AccessibilityNodeFeedbackUtils.prepareSpans` removes a node text's LocaleSpans and wraps the text in the locale from `getPreferredLocaleByNode`, which uses the window locale on Android 14 and later. So on this TalkBack the tag is present in the accessibility node but not used for the voice.

## Expo Go fallback (no native module, main's path)

- The chips are ordinary Pressables.
- Touch, swipe and double-tap work, and the speech is the same as above.
- After a chip is chosen, the list closes and focus moves to the top of the screen ("FIXLINE"). That happens in both builds and already happens on main.

Not exercised: the overlay's disabled state. No tagged button is disabled in the app today; the Kotlin guard in a11y.test.mjs covers it.
