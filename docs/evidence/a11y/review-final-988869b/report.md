# Final design:accessibility-review of main, Report, Result, Map and About

- Date: 2026-12-04
- main: 988869ba462e0415307e8d62f4b28f9e379234eb (after #89, #90, #91, #92 and #77)
- Reviewer: a fresh agent with no stake in the fixes. It invoked the `design:accessibility-review` skill and reviewed the code in a detached worktree at that SHA.
- Screenshots it opened (22, under docs/evidence/a11y/): orientation/41-portrait-final-report.jpg, orientation/45-portrait-final-report-ax5.jpg, orientation/22-landscape-report.jpg, orientation/29-landscape-report-ax5.jpg, orientation/23-landscape-report-form.jpg, orientation/28-landscape-result-ax5.jpg, orientation/38-landscape-result-report-ax5.jpg, orientation/31-landscape-map-list-ax5.jpg, orientation/32-landscape-map-card-ax5.jpg, orientation/26-landscape-map-card.jpg, orientation/30-landscape-about-ax5.jpg, orientation/36-landscape-result-error-actions.jpg, orientation/40-landscape-result-content-insets.jpg, selected-mark/02-duplicate-choice-after-default.jpg, selected-mark/03-duplicate-choice-after-ax5.jpg, tab-role/03-tabs-about-ax5.jpg, language-of-parts/04-language-chips-ax5.jpg, orientation/46-portrait-final-result-ax5-end.jpg, orientation/47-portrait-final-map-ax5.jpg, language-of-parts/02-report-es-default.jpg, language-of-parts/03-report-es-ax5.jpg, orientation/33-portrait-map-list-ax5-after-rotate.jpg
- The text below the line is the agent's final report, verbatim.

---

AA blockers: 3

**1. 1.4.4 Resize text.** `mobile/src/components/Text.tsx:4` (`CHROME_FONT_SCALE = 1.5`), applied at `ui.tsx:101, 168, 219–220, 223, 253, 258` and `TabBar.tsx:27`.
- **Who is affected:** low-vision users who enlarge text with Dynamic Type or Android's font size.
- **What stops growing:** every PrimaryButton and SecondaryButton label stops at 150%. That includes "Call 911", "Write my report", "Same issue · add mine" and the language chips. So do the tab labels, title bars and brand bar.
- **By how much:** 13 pt labels reach 19.5 pt, where 200% needs 26 pt. "Call 911" reaches 24 pt, where it needs 32 pt. There is no Large Content Viewer.
- **Body text passes:** it is capped at 2x.
- **Evidence:** `docs/evidence/a11y/orientation/28-landscape-result-ax5.jpg` and `38-landscape-result-report-ax5.jpg` show button labels at AX5 clearly smaller than the body text beside them. Also `language-of-parts/04-language-chips-ax5.jpg`.
- **Why it counts:** the SC exempts only captions and images of text. iOS Zoom is a screen magnifier, which WCAG counts as assistive technology, so Zoom can't be how this SC is met. Apple's own bars not scaling doesn't change the SC. Leaving the cap is still Dhruv's call, but it is a failure.
- **Smallest fix:** set the constant to 2, then re-shoot AX5 in portrait and landscape. Labels already wrap (`flexShrink: 1`), and the tab bar's minHeight grows.

**2. 3.1.2 Language of Parts: language names in their own script inside English text.** `mobile/src/languages.ts:12–14` returns the native label, and it is used at:
- `index.tsx:308` ("Report in 中文")
- `result.tsx:268` ("Your report · 中文")
- `result.tsx:761` and `772` (the hints)
- `result.tsx:403` (the announcement "Your report is ready, in 中文.")
- `ClusterCard.tsx:218`

**Who is affected:** VoiceOver and TalkBack users. The name is read by the English voice. Detect Languages might catch 中文 and Русский, but not "Tiếng Việt".

**Evidence:**
- The code above.
- `language-of-parts/02-report-es-default.jpg` shows "YOUR REPORT · ESPAÑOL".
- WCAG technique H58 uses exactly this case as its example: a language name written in its own language. #92 already treated the chips as a failure on that basis.

**Smallest fix:** add an English name to each LANGUAGES entry and return it from `languageName()`. The chips keep their tagged native labels (`index.tsx:323`).

**3. 3.1.2 Language of Parts: Android has no language tag at all.**
- **Where:** `result.tsx:269–271`, `ResultParts.tsx:310` and `index.tsx:326` tag text only with `accessibilityLanguage`. React Native 0.88 implements that prop on iOS only, and STATUS.md says the same. Nothing in mobile/src uses LocaleSpan or a native prop instead.
- **Who is affected:** TalkBack users who pick es, zh, fil, vi or ru. The translated report, the app's main output, is read in the device voice with no language information.
- **Smallest fix:** this needs a dev build. Either a small native Text that applies a LocaleSpan, or a patch adding Android support for `accessibilityLanguage`. Until then, record Android as not meeting 3.1.2.

## Should fix (not blockers)
- **2.4.3 focus loss.** The first two cases are likely failures but can't be proven without a device. In each, the focused control goes away and nothing takes focus:
  - the language list collapses when a chip is chosen (`index.tsx:327–330`)
  - "Something else" removes itself (`result.tsx:669–679`)
  - "Use this category" and the keyed ScrollView swaps (`509–517, 578, 598, 627, 775`)
  - "Write my report" is replaced by "Copy report" (`888–929`)
  - Add to map (`AddToMap.tsx:36–52`)
  - the location "Change" link and the address resolving (`index.tsx:243–299`)

  Fix: move focus to the new heading or the first new option, as #76 does.
- **Closing the card:** focus returns to the map heading, not the row or pin that opened it (`map.tsx:233–244`). There is no `onAccessibilityEscape` (`ClusterCard.tsx:173`).
- **Map reading order:** the pins come before the "San Francisco" heading and the List toggle (`map.tsx:279–365`).
- **TextLink defaults to the link role** (`ui.tsx:183`), but these act as buttons. Fix: pass `accessibilityRole="button"`.
  - "Retry check" (`ResultParts.tsx:307`)
  - "Change category" (`result.tsx:863`)
  - "Change the location" (`index.tsx:255`)
  - "Use my location instead" and "Cancel" (`AddressEntry.tsx:124, 127`)
- **Pin agency shown by colour only** (`map.tsx:105`). The hues have similar lightness, 6.4–7.3:1 against the map ground. Not counted, because the List view on the same screen and the card give the agency in text. A letter on the pin would fix it.
- **AX5 layout.** 1.4.4 is met here, because all the text is still shown.
  - Words break mid-word: "ESPAÑO/L" and "РУССК/ИЙ" (`index.tsx:413`), "CONFIDEN/CE" (`ResultParts.tsx:381`), "LOCATIO/N" (`ClusterCard.tsx:256`).
  - The "…" mark is likely clipped (`ResultParts.tsx:384`, 16 pt wide).
  - Fixing blocker 1 will make the chips worse. Use two columns at large font scales.
- **Map in landscape at AX5** (`orientation/31`, `32`):
  - The fixed Summary takes about half the height.
  - The card's scrolling body shows about two lines and covers the Summary's last line.
  - With a card open in list mode, the list has zero height (`map.tsx:352–353`).

  It still works by scrolling. Fix: let the Summary collapse while a card is open.
- **Brand bar heading:** its View isn't `accessible`, so iOS ignores the header role (`ui.tsx:217`).
- **No error state on the Map:** offline it shows "Connecting to the live map…" forever, and it never announces when loading finishes (`map.tsx:366–371`).
- **Note field:** the 500-character limit isn't in the label or hint. Extra typing is dropped silently, and the counter only changes colour (`index.tsx:341–364`).
- **Targets under 48.** These aren't AA in 2.1: Back is about 46 with its hitSlop (`ui.tsx:244–247`), the acknowledgement box is about 46, and the address input is 44 (`AddressEntry.tsx:136`).
- **2.5.3 for 2.5 s:** the secondary Copy button shows "Copied" but keeps the name "Copy details for the city" (`result.tsx:222`).

## Nits
- "1 open reports" in the duplicate row's label (`ResultParts.tsx:216`).
- The confidence bar uses the progressbar role for a fixed value (`ResultParts.tsx:107`).
- The pipeline step labels drop the time and note (`ResultParts.tsx:80`).
- The loading skeleton reads "Routed to" with nothing after it (`ResultParts.tsx:191`).
- The 100 ms clock (`ResultParts.tsx:33`). The loading exception in 2.2.2 applies, but 1 s would be enough.
- The place list's selected state is only in each row's label, and the list shows no visible selection (`PlaceList.tsx:39`).
- "Something else" draws an empty radio circle but is a button (`ResultParts.tsx:269`).
- The 15 pt check mark (`ui.tsx:165`) and the fixed 20 pt pin badge (`map.tsx:415`) don't scale with text.
- Mock mode tags English mock text with the chosen language.
- `collapsable={false}` on the tab bar would make sure Fabric doesn't flatten the View and drop its tabbar role (`TabBar.tsx:10`).

**Contrast: all text and UI pairs pass.**
- Grey `#8D867B` on `#1E1C19`: 4.72:1. On `#161513`, for inactive tabs: 5.06:1.
- Danger red: 5.90:1, and 5.50:1 on the card surface.
- Input and button borders: 4.72–5.06:1.
- The selected check mark: 10.15:1.

## Verified fixed
- **#89 (4.1.2):** `TabBar.tsx:6, 10, 17–18` use `tabbar` and `button` on iOS, `tablist` and `tab` elsewhere, with a `selected` state. The `tab-role/` screenshots show the bar renders as before.
- **#90 (1.4.1):** `ui.tsx:138, 165` show a check mark when selected. `selected-mark/02` and `03` show it at the default size and AX5.
- **#91 (4.1.3):** `result.tsx:436, 439, 447` announce on every path: the count with "Say whether yours is the same issue", or the failure, including after a retry.
- **#92 (3.1.2):** fixed on iOS for the report's title, body and next steps (`result.tsx:269–271`), the 911 card's body (`ResultParts.tsx:310`) and the chips (`index.tsx:326`). It does not cover Android (blocker 3) or the inline names (blocker 2).
- **#77 (1.3.4):** `app.json:6` is "default". There is no Info.plist or Stack orientation override, and `_layout.tsx:19` pads each screen for the side insets. `orientation/22–40` show all four screens working in landscape at the default size and AX5.

## Not verified (needs a device)
- **VoiceOver speech:**
  - whether tabs get "tab, 1 of 3"
  - which voice reads the zh-Hans and fil tags
  - whether queued announcements survive the view swaps
  - whether the 911 focus move cuts off "Possible emergency"
- Where VoiceOver and TalkBack focus lands in each focus-loss case.
- Whether VoiceOver can read the react-native-maps pins on iOS.
- **TalkBack:** Android ignores `queue: true`, so the duplicate-check announcement may cut off the classification.
- The iOS 18 edge back swipe in landscape.
- Android in landscape and at its largest font size, and the Android live region in AddressEntry.
- Keyboard, Switch Access and iOS Full Keyboard Access focus visibility (2.4.7).
- The VoiceOver voice for the English UI when the device language isn't English (3.1.1).
- Voice Control names.
