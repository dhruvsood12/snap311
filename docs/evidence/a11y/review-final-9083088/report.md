# Final design:accessibility-review of main, Report, Result, Map, About and Welcome

- **Date:** 2026-12-09
- **main:** 9083088321772d73df9f22d026216a8e60a9b74a (after #114 D4, #112 deps, #115 D3c, #116 D5)
- **Reviewer:** a fresh agent with no stake in the fixes, on the most capable model. It invoked the `design:accessibility-review` skill and reviewed the source read-only in a detached worktree at that SHA. It used the device evidence under docs/evidence/a11y/ and did no device runs.
- **Previous final review:** the Dec 4 review at 988869b is kept as `a11y-review-final-report-988869b.md`.
- The text below the line is the agent's final report, verbatim.

---

## WCAG 2.1 AA audit: Fixline mobile at main 9083088 (Report, Result, Map, About, Welcome)

### 1. Summary and verdict
I found no WCAG 2.1 AA blocker in the source for Report, Result, Map, About or Welcome. The earlier blockers are fixed in code. All text now scales to 200% (`CHROME_FONT_SCALE = 2`, Text.tsx:4). Language names inside English text are English (languages.ts:3–14). Android gets language tags through `LocaleA11yView`. Every text colour pair passes 1.4.3.

Five Should-fix items remain:
- three flows where the control you pressed disappears and focus goes nowhere;
- map pins that show the agency by colour alone;
- map overlap in landscape at large text.

This verdict assumes VoiceOver behaves the way the code intends. No VoiceOver run on a real device exists in the evidence, because the Simulator has no VoiceOver. All the focus and speech evidence is TalkBack.

Screenshots I relied on, all under docs/evidence/a11y/: chrome-text-200/ax5-p-map-pins.jpg, ax5-p-map-card.jpg, ax5-l-map-card.jpg, ax5-p-report.jpg, ax5-p-report-langs.jpg and ax5-p-result-signals.jpg, plus welcome/ios-01 and ios-12. ax5-p-result-signals predates the label stacking: the code now stacks labels at a text scale of 1.3 or more, and I went by the code.

### 2. Findings, most severe first

**1. Should-fix: 1.4.1 Use of Color.** map.tsx:130–140 (pin fill) and map.tsx:219 (legend dot). Owner: design.
- **What fails:** a pin's agency is shown by hue alone. All four colours have nearly the same lightness (6.6–7.5:1 on the dark background), so lightness doesn't separate them.
- **For whom:** with deuteranopia simulated, Public Works vs SFPUC is ΔE≈4 and SFMTA vs Other is ΔE≈6. On a 16 pt dot those look the same. A red-green colour-blind resident can't tell Public Works pins from SFPUC pins, and the legend dots have the same problem.
- **Why not a blocker:** the List view and the card give the agency as text.
- **Fix:** add a per-agency letter or shape to the pin and the legend, for example P/M/U/O, or circle, square, diamond and triangle.

**2. Should-fix: 2.4.3 Focus Order.** result.tsx:911–917, with the action at ResultParts.tsx:314. Owner: design.
- **What fails:** "Retry check" sits inside the duplicate-check card. That card unmounts as soon as `contextState` becomes `'loading'`, so the button you pressed vanishes and nothing takes focus. The speech still plays.
- **Scenario:** a screen-reader user's place is reset. They then have to find "Same issue / Different" again, which is required before "Write my report". If the check fails again, the card comes back without focus.
- **Fix:** on retry, move focus to a ref on the "Checking open city reports…" row (result.tsx:866). When the check settles, move it to the result row or to the card that comes back.

**3. Should-fix: 2.4.3 Focus Order.** index.tsx:170–172 and 191–193, which remove the empty state at 295–322. Owner: App.
- **What fails:** after the camera or photo library closes, the view holding "Take photo" and "Choose photo" is replaced by the photo. Only "Photo added." is announced.
- **Scenario:** VoiceOver can't return to the button that opened the picker, because it no longer exists. Focus lands wherever the system puts it, usually the top of the screen.
- **Fix:** once the photo is set, call `setFocusAfter({ target: 'locating' })` (or focus a ref on the photo), and queue the announcement after it.

**4. Should-fix: 2.4.3 Focus Order.** Owner: design. Needs a device to confirm.
- **Where:** ClusterCard.tsx:229 ("Report it too" switches tabs) and map.tsx:473 with 390–400 (tapping a ring zooms in, and the ring is replaced by pins).
- **What fails:** in both, the control you pressed disappears, and nothing takes focus. After the zoom, nothing says what is now shown.
- **Fix:** after a zoom, announce "Showing N places" and focus the "San Francisco" heading. For "Report it too", make sure focus lands on the Report screen's top heading.

**5. Should-fix: 1.4.4 Resize text (1.4.10 in spirit).** Owner: design.
- **Where:** ClusterCard.tsx:246 (`maxHeight: '60%'`), map.tsx:193 and 577 (the Summary panel is positioned over the map), map.tsx:486–493 (the list's top is below the Summary and its bottom is the card height).
- **What fails:** in landscape at 200% text, the card covers the Summary's last line. Its body scrolls in about one line (chrome-text-200/ax5-l-map-card.jpg). In List mode with a card open, the list's top and bottom offsets add up to more than the screen, so the list has zero height.
- **For whom:** low-vision users in landscape.
- **Why not a blocker:** closing the card restores everything.
- **Fix:** while a card is open, collapse the Summary to the heading and the toggle. Give the list a minimum height, or let the card replace the list in List mode.

**6. Nit: 3.2.2 On Input / 4.1.2.** index.tsx:418–431. Owner: App.
- The language chips are radio buttons, but choosing one also commits it, closes the list and moves focus.
- Either expose them as buttons with a selected state, or keep the list open after a choice.

**7. Nit: 4.1.2.** ResultParts.tsx:308. Owner: design.
- `accessibilityRole="alert"` is set on a container that isn't itself an accessibility element and holds buttons and a checkbox.
- It does nothing for VoiceOver. On TalkBack its effect is unverified. The announcements already come from `announce` and `announceUrgent`, so drop the role.

**8. Nit: 1.3.1.** ClusterCard.tsx:57–64 and 40–53. Owner: design.
- Each card row is two stops: "ISSUE", then the value.
- Times read as "41 d ago" and "3 h ago".
- Make each row one element labelled "label: value", and spell out the units in the label.

**9. Nit: 4.1.2.** result.tsx:236. Owner: design. "Open sf311.org" leaves the app but is announced as a button. Use the link role.

**10. Nit: 1.3.2.** (tabs)/_layout.tsx:8–12. Owner: design.
- The Report tab mounts first and is spoken ("Fixline SF") before the welcome opens over it (welcome/notes.md, TalkBack section).
- Don't render the tabs until the show-once check has run, or start on /welcome.

**11. Nit.** ResultParts.tsx:239 and 393. Owner: design. The "…" mark in the evidence table is cut to ".." at 200% (ax5-p-result-signals.jpg). It is decorative and left out of the row's label.

### 3. Contrast checked (WCAG relative luminance)

| Pair | Ratio | Result |
|---|---|---|
| Text #ECE7DE on background #161513 / card #1E1C19 / fill #282521 | 14.82 / 13.80 / 12.38 | Pass |
| Muted #A9A297 on background / card / fill | 7.21 / 6.72 / 6.03 | Pass |
| Faint #8D867B (labels, inactive tabs, placeholders, About footer) on background / card | 5.06 / 4.72 | Pass |
| Faint #8D867B on fill #282521 | 4.23 | Would fail, but no faint text sits on that fill (checked every use) |
| Yellow #F2C230 (links, accent labels) on background / card | 10.89 / 10.15 | Pass |
| #161513 text on the yellow button / pressed #BF961A | 10.89 / 6.60 | Pass |
| Red #E2725B on background / card | 5.90 / 5.50 | Pass |
| Text on the photo scrim over a white photo (#32312F) | 10.55 | Pass |
| Borders of inputs, secondary buttons and radio rings (#8D867B) | 5.06 / 4.72 | Pass (1.4.11) |
| Button corner marks (55% white) | 5.18 | Pass |
| Agency dots on background | 6.60–7.52 | Pass, but see finding 1 |
| Card borders #3A3631 | 1.52 | Decorative only, not a control |
| Disabled yellow button text | 3.14 | Exempt |

### 4. Couldn't judge from source and screenshots
- **VoiceOver on a device.** Specifically:
  - whether focus reaches the Welcome heading after the 250 ms delay and the fade;
  - whether the escape gesture closes the Welcome;
  - whether queued announcements survive screen changes;
  - how "expanded" and the radio values are spoken;
  - where focus lands after the photo picker closes.
- Whether VoiceOver can reach and activate the map pins (react-native-maps) on iOS, and where focus goes after a ring zoom.
- Android: whether the AddressEntry live region announces when it switches from "none" to "polite" as the result row appears.
- How the screen readers say "·", "1 / 2", "±5 m", "0.31 conf." and "−122.4194".
- Visible keyboard focus with Switch Access and Full Keyboard Access on the custom buttons (2.4.7).
- What TalkBack does with the alert role in finding 7.
- Android language tags exist only in a dev or production build. `LocaleA11yView` is null in Expo Go.
- A real first install, and where focus lands after closing the Welcome opened from About, on Android.
- Android at its largest font size in landscape.
