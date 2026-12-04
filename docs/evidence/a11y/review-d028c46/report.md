# Independent accessibility review of Fixline main at d028c46

- **Date:** 2026-12-04. The report was handed back at 21:26 UTC.
- **Commit reviewed:** `d028c46f4e3ca4b2e00e42f002f7657112829cbd`, origin/main at the time, checked out read-only in a detached worktree.
- **Scope:** WCAG 2.1 AA, on the Report, Result, Map and About screens.
- **Reviewer:** a fresh subagent with no earlier context, started from the design lane session. It ran the `design:accessibility-review` skill and read the mobile/ source.
- **Screenshots:** iOS Simulator, iPhone 17 Pro, mock mode, taken from this commit at default text size and AX5 (`accessibility-extra-extra-extra-large`). They were in a session scratch folder and are not committed.
  - **Provided (33):** 01-report-empty-default.jpg, 02-report-photo-default.jpg, 03-report-photo-scrolled-default.jpg, 04-result-pick-default.jpg, 05-result-pick-selected-default.jpg, 06-result-after-pick-default.jpg, 07-result-report-default.jpg, 08-result-report-scrolled-default.jpg, 09-map-default.jpg, 10-map-card-default.jpg, 11-map-list-default.jpg, 12-map-list-card-default.jpg, 13-about-default.jpg, 14-about-scrolled1-default.jpg, 15-about-scrolled2-default.jpg, 16-about-ax5.jpg, 17-about-ax5-s1.jpg, 18-about-ax5-s2.jpg, 19-about-ax5-s3.jpg, 20-about-ax5-s4.jpg, 21-map-ax5.jpg, 22-map-card-ax5-scrolled.jpg, 23-map-list-ax5.jpg, 24-map-mode-ax5.jpg, 25-report-photo-ax5.jpg, 26-report-photo-ax5-scrolled.jpg, 27-result-pick-ax5.jpg, 28-result-pick-selected-ax5.jpg, 29-result-pick-ax5-scrolled.jpg, 30-result-after-pick-ax5.jpg, 31-result-signals-ax5.jpg, 32-result-report-ax5.jpg, 33-result-report-end-ax5.jpg.
  - **Opened by the reviewer (21):** 01-report-empty-default.jpg, 02-report-photo-default.jpg, 06-result-after-pick-default.jpg, 07-result-report-default.jpg, 09-map-default.jpg, 12-map-list-card-default.jpg, 16-about-ax5.jpg, 19-about-ax5-s3.jpg, 20-about-ax5-s4.jpg, 21-map-ax5.jpg, 22-map-card-ax5-scrolled.jpg, 23-map-list-ax5.jpg, 24-map-mode-ax5.jpg, 25-report-photo-ax5.jpg, 26-report-photo-ax5-scrolled.jpg, 27-result-pick-ax5.jpg, 29-result-pick-ax5-scrolled.jpg, 30-result-after-pick-ax5.jpg, 31-result-signals-ax5.jpg, 32-result-report-ax5.jpg, 33-result-report-end-ax5.jpg.
- **What came of it:**
  - Four of the AA blockers were admitted and merged one at a time: #89 (4.1.2 tab roles on iOS), #90 (1.4.1 selection not by colour alone), #91 (4.1.3 duplicate check announced), #92 (3.1.2 language of parts).
  - The orientation item (1.3.4) is #77, waiting on Dhruv's decision.
  - The 1.5x chrome cap (S4) is also Dhruv's call.
- **Copy:** everything below the line is the reviewer's own output, copied byte for byte from its hand-back. Nothing is edited, summarised or reordered.

---

AA blockers: 5
Orientation: fails 1.3.4. app.json:6 sets `"orientation": "portrait"`, which locks both platforms. The "essential" exception doesn't apply: the camera is the system picker, and the map, forms and report all work in landscape. People with fixed-mount (for example wheelchair-mounted) phones can't use the app. Fix: remove the lock.

**Blockers**
1. **4.1.2, TabBar.tsx:15 (and :8).** `accessibilityRole="tab"`/`"tablist"` map to no iOS trait: in RN 0.88's accessibilityPropsConversions.h, `fromString` falls through to None. VoiceOver says "Selected, Report", "Map", with no role and no "1 of 3". Expo-router's own BottomTabItem.js:140 works around this ("role: 'tab' doesn't seem to work as expected on iOS"). Fix: use `button` on iOS and `tab` elsewhere, and put `tabbar` on the container on iOS.
2. **4.1.3, result.tsx:790–851.** The duplicate-check result arrives with no announcement. It is either "N open reports" plus a required Same/Different choice, or a "Duplicate check failed" card that needs the acknowledgement box ticked. Either way "Write my report" stays disabled. FaultCard's `accessibilityRole="alert"` (ResultParts.tsx:299) doesn't announce anything: on Android it only sets a roleDescription, on iOS it does nothing. There is no `announce` for contextState. Fix: announce when the check becomes ready (with the count) or fails.
3. **3.1.2, result.tsx:266–268.** The report title, description and next steps are shown in es/zh/fil/vi/ru with no `accessibilityLanguage`, so VoiceOver reads them with the English voice. The language chips have the same problem (index.tsx:321: "中文", "Русский"). Fix: `accessibilityLanguage={report.language}` / `{option.tag}` (iOS).
4. **1.4.1, result.tsx:813–824 with ui.tsx:301,312.** The selected duplicate choice differs only by a yellow border and yellow text. Measured against the unselected button: border luminance 2.15:1, text 1.36:1, fill 1.07:1. Compare screenshots 06 and 07. Fix: add a check icon or a "Selected" word, or a solid fill.
5. **1.4.4, Text.tsx:4.** `CHROME_FONT_SCALE = 1.5` caps every button label, tab label, title bar and brand bar (ui.tsx:101,164,215–219,249,254; TabBar.tsx:25). 13pt button and tab text stops at 19.5pt, well short of 200%. Screenshots 26 and 33 show button labels smaller than body text at AX5. Fix: raise the cap to 2, and add `accessibilityShowsLargeContentViewer` on the tabs. This one is a judgement call if you treat iOS Zoom as enough.

**Should-fix**
- **2.4.3 focus loss (needs a VoiceOver check).** In these transitions the focused control disappears and nothing takes focus:
  - the keyed ScrollView swaps from loading to picker to report (result.tsx:572/592/621/769)
  - "Something else" (663–673) and "Use this category" (503–511)
  - "Write my report" being replaced by "Copy report" (882–923)
  - "Add to map" being replaced by "On the map" (AddToMap.tsx:36–52)
  - picking a language chip (index.tsx:326–329)
  - the location "Change" link removing itself, and the address resolving (index.tsx:243–287)

  Fix: send focus to the new heading or control with `sendAccessibilityEvent(ref,'focus')`.
- **Actions announced as links.** TextLink defaults to the link role (ui.tsx:179), so these read as links: "Retry check" (ResultParts.tsx:305), "Change" category (result.tsx:857), "Change" location (index.tsx:255), and "Use my location instead" and "Cancel" (AddressEntry.tsx:124,127). Fix: give them `button`.
- **Map pins show agency by colour alone** (map.tsx:105). The pin colours differ from each other by only 1.04–1.14:1 in lightness. The list view and the card give the agency in text, so I didn't count this as a blocker. Fix: add a letter or shape to the pin.
- **AX5 layout problems:**
  - Fixed label columns split words: "CONFIDEN/CE" (ResultParts.tsx:379, width 92; screenshots 31–32) and "LOCATIO/N" (ClusterCard.tsx:256; screenshot 22).
  - The "…" mark is clipped to ".." (ResultParts.tsx:382).
  - In list mode with a card open, the list has zero height and the map is fully covered (screenshot 21).

  Fix: stack the label above the value when fontScale is large.
- **Map reading order (needs a VoiceOver check).** map.tsx:279–365 puts the markers before the Summary. Because RN groups children, VoiceOver probably visits every pin before the heading and the List toggle.
- **Note field** (index.tsx:340–363). The 500-character limit isn't in the label or hint, and typing just stops at the limit with no feedback.
- **Brand bar heading** (ui.tsx:213). The View isn't `accessible`, so on iOS the header role and label are ignored.
- **Closing the card** sends focus to "San Francisco" instead of the row or pin that opened it (map.tsx:233–244). There is also no `onAccessibilityEscape` on ClusterCard.tsx:173.
- **Targets under 48:** the TitleBar back button is about 46 with hitSlop (ui.tsx:240), the acknowledgement checkbox is about 46, and the address input is 44 (AddressEntry.tsx:136).
- **Category radios** have no radiogroup container (result.tsx:634).
- **Android keyboard focus** isn't styled on Pressables (2.4.7, needs a device check).

**Nits**
- The secondary copy button's accessible name stays "Copy…" while the visible label says "Copied" (result.tsx:220, 2.5 s).
- "1 open reports" in the duplicate row's label (ResultParts.tsx:216).
- The pipeline step labels drop the time and note (ResultParts.tsx:80).
- The confidence bar uses the progressbar role for a fixed value (ResultParts.tsx:107).
- The loading skeleton reads "Routed to" with nothing after it.
- The 100 ms elapsed clock in the title bar (ResultParts.tsx:33).
- The list's selected state is only in the label text, not in `accessibilityState` (PlaceList.tsx:34).

**Contrast passes.** The lowest text pair is grey `#8D867B` on `#1E1C19`, used for placeholder and label text, at 4.72:1. Danger `#E2725B` on the background is 5.90:1. Input and button borders are 4.72–5.06:1. The darker borders at 1.52:1 are decorative only.

**What I couldn't verify (no device):**
- whether announcements survive the view swaps or get cut off
- whether the focus moves for the 911 card and the place card land (the code path looks valid under bridgeless)
- react-native-maps marker labels under VoiceOver
- the Android live region in AddressEntry
- the 911, error, translated-report and language-picker states, which have no screenshots
