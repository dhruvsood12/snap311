# Fresh design:accessibility-review of main: Report, Result, Map and About

- Date: 2026-12-08
- main: 4768cc8. Current main 38f51b3 (#99) differs only in docs; mobile/ is identical.
- Reviewer: a fresh agent. It invoked the `design:accessibility-review` skill and read the code in a detached worktree at 4768cc8.
- Screenshots: the 46 shots in docs/evidence/a11y/chrome-text-200/ were taken at e7860e7, whose mobile/ tree is byte-identical to 4768cc8. It also used docs/evidence/a11y/language-names/01–08.
- Verified by the design session: blocker 1 is in the code. `result.tsx:222` sets `accessibilityLabel={label}` while the visible label is `shown`, which reads "Copied" for 2.5 s.
- Below the line is the agent's final report, verbatim.

---

AA blockers: 1
Android language tag: Still fails 3.1.2 on Android. In RN 0.88, `accessibilityLanguage` works on iOS only. `ViewAccessibility.js:339–341` marks it `@platform ios`, and no Android Kotlin or Java code reads it. I checked this in /Users/dhruvsood/CalHacks/mobile/node_modules because the review checkout has no node_modules. TalkBack therefore reads these in the device voice: the translated report (`result.tsx:269–271`), the 911 body (`ResultParts.tsx:310`) and the native-script chips (`index.tsx:328`). iOS passes. Fixing it needs a dev build: a native Text that applies a LocaleSpan or `setTextLocale`.

**Earlier blockers 1 and 2 are fixed, checked in the code.**
- **1.4.4 (#96):** `CHROME_FONT_SCALE` and the default cap are both 2 (`Text.tsx:4, 6`). Every chrome Text uses the constant. Nothing imports RN's raw Text and nothing sets `allowFontScaling={false}`. In `ax5-p-result-signals`, `ax5-p-report`, `ax5-l-picker-bottom` and `ax5-l-*` tabs, button, tab and title text match the body size and wrap without clipping.
- **3.1.2 inline names (#95):** `languageName()` returns English names (`languages.ts:12–14`). All six call sites use it, and `language-names/04` and `05` show "Simplified Chinese". `LANGUAGES.label` appears only on the tagged chips.

## Blocker
1. **2.5.3 Label in Name, `result.tsx:222`** (the "Copy details for the city" button, `:923–926`). For 2.5 s after a tap, the button shows "COPIED", but `accessibilityLabel={label}` keeps the name "Copy details for the city". The visible text isn't in the name, so a Voice Control user who says "Tap Copied" gets no match. Impact is low and it only lasts 2.5 s, but it's a literal failure and needs no device to confirm. The primary Copy button is fine. Fix: `accessibilityLabel={copied ? \`Copied. ${label}\` : label}`.

## Should-fix
- **2.4.3, focus lost when the focused control unmounts and nothing takes focus (needs a device to confirm):**
  - language chip closes the list: `index.tsx:329–332`
  - address resolves: `:285–293`
  - "Something else": `result.tsx:669–679`
  - "Use this category": `:509–517`
  - keyed ScrollView swaps: `:578, 598, 627, 775`
  - "Write my report" becomes Copy: `:888–929`
  - Add to map: `AddToMap.tsx:36–52`

  Fix: `setAccessibilityFocus` on the new heading or first new control, as the 911 card and the map card already do.
- **4.1.3, waiting states aren't announced.** "Write my report" can stay busy for up to 45 s (`http.ts:6`). The only cues are hint text and the busy state (`result.tsx:759–761, 914–921`), and the duplicate-check start (`:796–801`) is silent. I couldn't confirm whether VoiceOver speaks the busy change. Fix: announce "Writing your report in X…" when it starts.
- **Map reading order:** the MapView and its pins come before the "San Francisco" heading and the List toggle (`map.tsx:279–365`). Fix: put the Summary first in the tree and keep it on top with `zIndex`.
- **TextLink defaults to the link role for in-app actions** (`ui.tsx:183`): `index.tsx:257`, `result.tsx:863`, `ResultParts.tsx:307`, `AddressEntry.tsx:124, 127`. Fix: pass `accessibilityRole="button"`.
- **Pin agency shown by colour only** (`map.tsx:104–120`). The agency hues are only 1.04–1.14:1 against each other. It passes 1.4.1 only because the List view and the card give the agency in text. Fix: add a letter or shape to each pin.
- **Map in landscape at AX5:**
  - The Summary takes about half the height.
  - The card's body shows about one line (`ClusterCard.tsx:239`) and covers the Summary's last line (`ax5-l-map-card-body`).
  - With a card open, the list has zero height (`map.tsx:352–353`).

  Everything is still reachable by scrolling. Fix: collapse the Summary while a card is open.
- **Closing the card:** focus goes back to the map heading, not to the pin or row that opened it. There's no `onAccessibilityEscape` (`map.tsx:233–244`, `ClusterCard.tsx:173`).
- **Brand bar heading:** its View isn't `accessible`, so iOS ignores the header role and label (`ui.tsx:217`).
- **Note limit:** typing past 500 characters is dropped silently (`index.tsx:347–366`). Fix: announce when the limit is reached.
- **Pipeline rows:** each row's label drops its time or note, such as "0.1 s" or "when you ask" (`ResultParts.tsx:80`).
- **Map offline:** "Connecting to the live map…" stays up forever, with no error state (`map.tsx:366–371`).
- **Targets under the project's 48:** Back is about 46 at the default size (`ui.tsx:244–247`), and the address input is 44 (`AddressEntry.tsx:136`).

## Nits
- **AX5 clipping:**
  - "○" in the 18 pt mark column shows as "C" (`ResultParts.tsx:342`, `ax5-p-error`).
  - "…" shows as ".." (`:384`, `ax5-p-result-signals`).
  - Words break mid-word: "CONFIDEN/CE" (`:381`) and "LOCATIO/N" (`ClusterCard.tsx:256`, `ax5-p-map-card-body`).
- "1 open reports" in the duplicate row's label (`ResultParts.tsx:216`).
- The confidence bar uses the progressbar role for a fixed value (`:107`).
- The loading clock updates every 100 ms (`:33`).
- "Something else" draws an empty radio circle but is a button (`:269`).
- The place list's selection shows only in each row's label, not on screen (`PlaceList.tsx:39`).
- "1 / 2", "41 d ago" and "3 h ago" are read literally (`index.tsx:191`, `ClusterCard.tsx:38–50`).
- Mock mode tags English text with the chosen language.

## Contrast: all pass
| Pair | Ratio |
|---|---|
| Lowest text: placeholder `#8D867B` on `#1E1C19` | 4.72:1 |
| Inactive tabs and labels | 5.06:1 |
| Danger red | 5.50–5.90:1 |
| Accent | 10.15:1 and up |
| Input, button, radio and checkbox borders | 4.72–7.21:1 |
| Pins against the map ground | 6.36–7.25:1 |
| Disabled Identify (exempt) | 3.14:1 |

Card and rule borders are 1.2–1.5:1, but they're decorative.

**Orientation (1.3.4) passes.** `app.json:6` is "default" and nothing locks it. All four screens work in the `ax5-l-*` shots.

## Couldn't verify
- Where VoiceOver and TalkBack focus lands in each focus-loss case.
- Whether VoiceOver reads the react-native-maps pins on iOS.
- Whether the Android pin title fix holds.
- Whether VoiceOver speaks the busy-state change.
- Whether Android announcements interrupt each other, since `queue` works on iOS only.
- Whether tabs are read as "tab, 1 of 3".
- 2.4.7 focus visibility with a keyboard, Switch Access or Full Keyboard Access.
- Android at its largest font size and in landscape.
- The address entry at AX5: there's no screenshot of it.
- The VoiceOver voice for the English UI when the device language isn't English (3.1.1).
