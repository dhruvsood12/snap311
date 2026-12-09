# TalkBack speech: report-language tagging (3.1.2), Android

## Setup

- Emulator: Pixel 7 profile, Android 16 (google_apis arm64).
- Screen reader: TalkBack 16.0.0.738667889 with Google TTS, Spanish (Spain) voice installed.
- App: debug build of this branch, mock mode.
- Each line below is TalkBack's own `SpeechControllerImpl: Speaking fragment text=… locale=…` log line at VERBOSE level, i.e. the text and locale TalkBack sends to text-to-speech.
- Gestures were real TalkBack gestures sent as touchscreen events through the emulator console: touch to explore, swipe right, double-tap, and swipe up-then-down to change the reading control followed by swipe down to move by it.

## Language chips (dev build, after the touch fix; touch, swipe and double-tap rechecked with the keyboard fix)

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

## Keyboard (dev build with the keyboard fix)

Keys were sent with `adb shell input keyevent`. The focused view was read from `uiautomator dump`, and TalkBack's speech from its log.

| Keys | Result |
|---|---|
| Tab from the top of the capture screen, list open, TalkBack off | Your photo, Retake, Change the location, Done, then one stop per chip (the overlay): English, Español, 中文, Filipino, Tiếng Việt, Русский, then the note field |
| Enter on 中文, TalkBack off | selects it: "Report in Simplified Chinese" |
| Space on Tiếng Việt, TalkBack off | selects it: "Report in Vietnamese"; the page does not scroll |
| Tab across the chips, TalkBack on | "not checked. English Radio button", "not checked. Español Radio button", … "checked. Tiếng Việt Radio button", "not checked. Русский Radio button", then "Note, optional" |
| Enter on Русский, TalkBack on | selects it: "Report in Russian" |
| Tab to Identify, then Enter | opens the Result screen |

- An earlier build had a gap: with TalkBack on, Tab landed on each chip in silence, because the focused view was the Pressable, which TalkBack ignores.
- Now the overlay is the keyboard stop, and the Pressable gets `accessible={false} focusable={false}`.
- `uiautomator` reports each Pressable as `focusable=false clickable=false`, and each overlay as focusable.
- These runs used a cold Metro and a fresh install. Metro started with `CI=1` doesn't watch files, and an earlier run on a stale bundle wrongly showed two stops per chip.

## Reading by word and by character (dev build after the review fix, Simplified Chinese report, mock text)

Report text puts its LocaleSpan in the view's content description, which gives TalkBack character, word and paragraph movement. The mock text is English, so hearing a zh-Hans voice read it is expected here: it shows the tag reaching the voice.

| Gesture | Spoken |
|---|---|
| touch the description | the description (en_US) |
| reading control Words, swipe down ×4 | "Mock", "data", "no", "Claude", each zh_Hans |
| reading control Characters, swipe down ×3 | "capital M" ("mike"), "o" (zh_Hans, "oscar"), "c" (zh_Hans, "charlie") |
| touch the title | "Mock report: Blocked sidewalk" (en_US) · "Heading" |

TalkBack applies the span's locale when it reads by word or character. When it reads the whole node, it applies the window locale (see below). `android-04-talkback-read-by-character.jpg` shows the focus ring on the description during the character run.

## Report text (dev build, Spanish report, mock data)

| Gesture | Spoken |
|---|---|
| touch the title | "Mock report: Blocked sidewalk" (en_US) · "Heading" |
| swipe right | the description (en_US), then the next steps (en_US) |
| touch the description | the description (en_US) |

## Voice language: TalkBack overrides the tag when it reads a whole item

The span carries each chip's language (`es`, `zh-Hans`, …). When TalkBack reads a whole item, it speaks with the app window's locale instead:

- **en-US system:** every chip and the report text are spoken en_US. So is "Change the report language", which has no tag.
- **es-ES system (control run):** every chip, including "English" (tagged `en`), is spoken es_ES.

TalkBack's `AccessibilityNodeFeedbackUtils.prepareSpans` removes a node text's LocaleSpans and wraps the text in the locale from `getPreferredLocaleByNode`, which uses the window locale on Android 14 and later. So on this TalkBack, a whole-item read doesn't use the tag for the voice; reading by word or character does.

## Expo Go fallback (no native module, main's path)

- The chips are ordinary Pressables.
- Touch, swipe and double-tap work, and the speech is the same as above.
- After a chip is chosen, the list closes and focus moves elsewhere: to the top of the screen ("FIXLINE"), or to "Change the location" when the screen has scrolled. This happens in both builds and on main, and with a keyboard too.

Not exercised: the overlay's disabled state. No tagged button is disabled in the app today; the Kotlin guard in a11y.test.mjs covers it.
