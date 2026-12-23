# Fixline accessibility review

- **Code reviewed:** main at `eb780373723a9add19768154c0272add6011c181`, in a clean checkout, on 2026-12-23.
- **PR #294:** read at `45e3868`, its head on 2026-12-23.
- **Standard:** WCAG 2.1 A and AA applied to a native app, with Apple's and Android's guidance where WCAG is silent.
- **Reviewer:** a fresh agent with no part in designing or building Fixline.
- **Method:** a code review. I read every screen, every component, the tokens, the strings and the native code the app relies on (React Native 0.88.1, react-native-maps 1.29.11). No simulator, emulator or phone was used. The device checklist below says what one device session must confirm.

## Verdict

**Fixline does not meet WCAG 2.1 AA today.** Most of it is in good shape: contrast, target size, labels, focus moves and announcements are handled with more care than in most apps. Four things stand in the way. Three are on the Map tab.

1. A person who can't see the map can't find out **where** any reported problem is.
2. On iPhone, the **map pins reach VoiceOver with no name**. The code shows this; a phone must confirm what is heard.
3. At 200% text the **Map tab loses content in landscape**. A place card's details and both its buttons have 2 to 15 points of height on most iPhones.
4. On Android in Expo Go, the only way the app runs today, a **translated report carries no language mark**. The owner already knows this and accepted it.

The 911 path has no blocking WCAG failure, but it has three gaps worth fixing first, because they matter most on someone's worst day (S1, S2, S3).

| Severity | Count | Meaning here |
|---|---|---|
| Blocks AA | 4 | A criterion is not met, and someone loses information or a function |
| Should fix | 12 | People are hurt, or a strict auditor could fail a criterion narrowly |
| Minor | 12 | Friction or polish |

## Findings

### Blocks AA

#### B1. Without seeing the map, nobody can tell where a problem is
- **Who and what:** blind people, and anyone who uses List view. A list row says "Graffiti, 1 report, Cleanliness". Two graffiti reports on different streets read exactly the same. The place card doesn't help: its Location row says "Pin rounded to about 100 meters". The card then asks "Same issue? +1", which can't be answered without knowing the place.
- **Criteria:** 1.1.1 Non-text Content and 1.3.1 Info and Relationships. The map shows position; no text gives it.
- **Where:** `mobile/src/components/PlaceList.tsx:45-48` (the address is null on today's data, and the place name is dropped for San Francisco at `mobile/src/mapPlace.ts:84`), `mobile/src/components/ClusterCard.tsx:249-252`, and the pin labels in `mobile/src/app/(tabs)/map.tsx:722-728`.
- **Evidence:** the map service gives out only a city name as `place` (`convex/functions/reports.ts:65-67`, `:163-176`), and the app doesn't send the city yet, so even that is null for new reports.
- **I tried to disprove it:** no coordinate, distance or street appears in any row, card or label. It stands.
- **Already known:** `docs/V2-MUST-LAND.md` row 18 says this had to land *before* the map functions were deployed. They were deployed on 2026-12-21 without it. The owner has already decided the source: "Server, from the rounded point" (`docs/DECISIONS.md:305`). It isn't a GitHub issue. It should be one.
- **Smallest fix:** add a coarse place name (a neighbourhood) to each map entry on the server, and show it in the row, the card's Location line and the pin label.
- **Certain.**

#### B2. On iPhone, map pins have no name
- **Who and what:** VoiceOver users on the Map tab, which opens on the map and not the list. They meet one stop per pin, and nothing in the code gives that stop a name or a role.
- **Criteria:** 4.1.2 Name, Role, Value and 1.1.1.
- **Where:** `mobile/src/app/(tabs)/map.tsx:713-755`. The label is passed as `accessibilityLabel`; `title` is passed on Android only.
- **Evidence, the code path:**
  - React Native puts the label on the marker's own wrapper view (`RCTViewComponentView.mm:472-473`; `accessibilityElement` returns `self`).
  - react-native-maps never puts that wrapper on the map. It inserts a different inner view (`RNMapsMapView.mm:445-447`).
  - That inner view is marked as something VoiceOver should stop on (`AIRMapMarkerManager.m:30`), and nothing copies the label or role to it (`RNMapsMarkerView.mm`, all of `updateProps`).
  - A MapKit pin's usual name is its title, and the app leaves the title empty on iPhone.
- **I tried to disprove it:** List view names every place, so the *task* can be done. That softens the harm, but the pins still fail, and they come after the List button in reading order. Android had the same fault on 2026-12-04, was called a blocker, and was fixed with `title`.
- **Smallest fix:** pass `title` on iPhone too, with the same silent callout Android already uses (`SilentCallout`), then check on a phone. If the title isn't enough, set the label on the inner view with a small native patch.
- **The missing label is certain. What VoiceOver says needs a device** (step V9).

#### B3. The Map tab loses content at 200% text, worst in landscape
- **Who and what:** people with low vision who use the largest text, above all with the phone on its side (some have it fixed to a wheelchair that way).
- **Criteria:** 1.4.4 Resize Text and 1.4.10 Reflow.
- **Part 1, the place card.** The count line, Close, the title and the kind of work sit in a fixed header, and only the rest scrolls. The bigger tab bar and the extra line in the redesign used up the room.

  | Phone, landscape, 200% text | Height left for the card's details and buttons |
  |---|---|
  | Android 412 x 915 | none (3 points short) |
  | iPhone 14 | 2 pt |
  | iPhone 15 Pro | 5 pt |
  | iPhone SE 3 | 8 pt |
  | iPhone 17 Pro | 15 pt |
  | iPhone 15 Pro Max | 42 pt |

  One button needs 56 pt. So "Same issue? +1", "Report it too" and every detail row are out of reach. For iPhone 14: 259 of screen above the tabs, less 64.7 for the map summary, is a 194.3 card; its fixed parts take 192.3. In portrait it is fine on large phones (148 pt on an iPhone 14) but tight on small ones (about 26 pt on an iPhone SE 3, 41 pt on a 360 x 640 Android).
- **Part 2, the list when the map is out of date.** In landscape at 200% the "isn't updating" notice pushes the list off the screen: its height comes to minus 9 to minus 27 points, with the key closed. Issue #219 records this only with the key open.
- **Part 3, the "couldn't load" screen.** It doesn't scroll. After Try again while offline, in landscape at 200%, 34 to 40 points are cut off at the top and at the bottom, which hides most of the last line.
- **Where:** `mobile/src/components/ClusterCard.tsx:263-284`, `mobile/src/mapLayout.ts:79-94`, `mobile/src/components/TabBar.tsx:58-84`; `mobile/src/app/(tabs)/map.tsx:470` and `:770`; `mobile/src/components/EmptyState.tsx:28-36`.
- **Evidence:** `layout_sums.py` and `layout-output.txt`. The tab bar sum matches a committed screenshot (96 pt against 95.5 measured in `docs/evidence/v2/map/ios-map-notconnected-light-ax5.png`). The last landscape picture of a card (`docs/evidence/a11y/focus-landscape/ios-05-landscape-ax5-map-card.jpg`) is the old design, and I found no landscape evidence for the redesign.
- **I tried to disprove it:** the tab bar does take real space, the header doesn't shrink, and no other route to +1 exists. Turning the phone upright brings the content back on most phones, but not for someone who can't turn it.
- **Smallest fix:** at large text, or whenever the card covers the map, keep only the Close row fixed and move the title and kind of work into the scrolling part. That gives back about 100 points. Put EmptyState in a ScrollView. Let the stale notice scroll with the list.
- **Certain from the sums. Confirm on a device** (steps L3 to L6).

#### B4. On Android in Expo Go, a translated report isn't marked with its language
- **Who and what:** TalkBack users whose phone is in one language and whose report is in another. The report, the app's main output, is read in the phone's voice.
- **Criterion:** 3.1.2 Language of Parts.
- **Where:** `mobile/src/components/LangText.tsx:33-38` falls back to plain text when the native part is missing, and Expo Go doesn't have it (`mobile/modules/locale-a11y/index.ts:20-21`). React Native 0.88.1's Android code never uses `accessibilityLanguage`; I searched it.
- **Already known:** `docs/STATUS.md`, Known limitations. The owner accepted it on 2026-12-05. I agree with the record. It also notes that TalkBack on Android 14 and later ignores the mark when it reads a whole item; that part is TalkBack's fault.
- **Smallest fix:** ship a development or store build for Android. The code is ready.
- **Certain.** iPhone is marked correctly in the code for all six languages; the voices need a device (step V7).

### Should fix

#### S1. A 911 warning can be missed, and then thrown away
- **Who and what:** anyone. You tap Write my report, then tap Change while Claude is writing (up to 45 seconds). If the answer is "possible emergency", nothing appears and nothing is spoken while the category list is open. If you then pick another category, the warning is deleted and you are never told.
- **Criterion:** 4.1.3 Status Messages, and plain safety.
- **Where:** `mobile/src/app/result.tsx:685-692` skips emergencies when it stores news for later; `:870` shows only the picker; `:592-601` clears the report when the category changes. A test pins this on purpose (`mobile/scripts/a11y.test.mjs`, "a report that arrives while the category picker is open").
- **Smallest fix:** when an emergency answer arrives, close the picker. The card then shows, scrolls into view and takes focus as it does today. **Certain.** Not changed by PR #294.

#### S2. There is no quick way to 911 until Claude has flagged a danger
- **Who and what:** someone standing by a fallen wire. "Call 911" is mentioned on the second welcome card, in About and in the Terms. Report and Result don't mention it. The only button appears after a photo, Identify, the duplicate question, Write my report and Claude's answer. In Los Angeles and San Diego no report is written, so the warning can never appear.
- **Criterion:** none; good practice for an app people may open in danger.
- **Where:** nothing in `mobile/src/app/(tabs)/index.tsx`; the only call button is `mobile/src/app/result.tsx:348`.
- **PR #294** adds "If someone is in danger, call 911." where no report can be written. That is a good start, but it is small grey text at the very end of the page and can't be tapped.
- **Smallest fix:** one short line with a real link, "In danger? Call 911", under the Report heading and near the top of Result, in every city. **Certain.**

#### S3. The Call 911 button comes last on its own card
- **Who and what:** people using the largest text have to scroll past the description to find it. Screen reader users swipe past the description too.
- **Criterion:** none failed, because it can be scrolled to.
- **Where:** `mobile/src/components/ResultParts.tsx:409-411` puts the description before the button.
- **Evidence:** at 200% on an iPhone SE 3, a two-sentence description puts the button at 543 to 603 of 553 visible points, so it is cut off. With three sentences it starts below the screen; on an iPhone 14 or 17 Pro it is cut off (`layout-output.txt`). `docs/STATUS.md` records this only for landscape.
- **Smallest fix:** in the emergency card, put the button straight after "This looks dangerous. Call 911." **Certain from the sums** (step L7).

#### S4. The emergency message is likely to be cut off, or half said twice
- **Who and what:** VoiceOver and TalkBack users. The app speaks "Possible emergency. This looks dangerous. Call 911." and moves focus to "This looks dangerous. Call 911." a quarter of a second later. Moving focus normally cuts speech off.
- **Criterion:** 4.1.3.
- **Where:** `mobile/src/app/result.tsx:331-337`. Already known (`docs/STATUS.md:668`); I agree.
- **Smallest fix:** say it once. Give the title the full label "Possible emergency. This looks dangerous. Call 911." and drop the separate message. **Needs a device** (step V8).

#### S5. On iPhone, "Why this route" never says it is closed
- **Who and what:** VoiceOver users hear "Why this route, button" with no hint that it opens anything. React Native on iPhone speaks "expanded" but has no word for the closed state (`RCTViewComponentView.mm:1617`). The other three open-and-close buttons change their name, so they are fine.
- **Criterion:** 4.1.2, narrowly.
- **Where:** `mobile/src/components/ResultParts.tsx:288-306`.
- **Smallest fix:** pass `accessibilityValue={{ text: 'collapsed' }}` on iPhone while it is closed. **Certain from the code.**

#### S6. The place card's title isn't a heading
- **Who and what:** screen reader users who move by headings skip the card. It is the biggest text on it.
- **Criterion:** 1.3.1, narrowly. Focus does land on it when the card opens, which is why I don't count it as blocking.
- **Where:** `mobile/src/components/ClusterCard.tsx:278`.
- **Smallest fix:** `accessibilityRole="header"`. **Certain.**

#### S7. The Result screen opens without saying what is happening
- **Who and what:** after Identify, a screen reader user hears "Back. Step 2 of 2, button" and then silence for up to 10 seconds. "Identifying…" is spoken only after Retry. "Step 2 of 2" is also the screen's only title, and it doesn't describe the screen.
- **Criterion:** 2.4.3 and 2.4.2 in spirit; neither fails.
- **Where:** `mobile/src/app/result.tsx:531-576` (no focus move on first load; compare `retryClassify` at `:708`), and `TITLE` at `:120`.
- **Smallest fix:** call `focusSoon('heading')` on first load too, and title the screen "Result, step 2 of 2". **Certain that nothing in the app says it. What the phone says by itself needs a device** (step V4).

#### S8. When a report fails, the spoken message leaves out the reason
- **Who and what:** a screen reader user hears "Couldn't write the report. Your photo, category and choices are kept." with focus on Try again. The reason ("Too many reports right now. Try again later, or copy the details below.") is only in the red card above the button, so they may keep trying.
- **Criterion:** 3.3.1 and 4.1.3. The text exists, so neither fails outright.
- **Where:** `mobile/src/app/result.tsx:582-589`, `mobile/src/a11yText.ts:24`.
- **Smallest fix:** speak the reason first, then the reassurance. **Certain.**

#### S9. Language names break in the middle of a word at normal text size
- **Who and what:** everyone who opens the language list, and hardest on people with dyslexia or low vision, or who are looking for their own language. The chosen language always breaks ("Engl / ish").
- **Criterion:** none; every letter is still there.
- **Where:** `mobile/src/app/(tabs)/index.tsx:630-631` and `mobile/src/components/ui.tsx:577`. The redesign added 32 points of padding around the row and 8 inside each button.
- **Evidence:** on a 402 pt iPhone a chip leaves 58 pt for the word, or 35 pt with the tick. "English" needs about 54 (51 measured in an old screenshot) and "Русский" about 64 (61 measured). On a 375 pt phone, English, Español, Filipino and Русский break even when not chosen. `docs/STATUS.md` mentions this for one chosen chip only; it is much wider now.
- **Smallest fix:** two chips a row below 1.3x, or give these chips no inner padding. **Certain from the sums** (step L1).

#### S10. Three waits are shown but never spoken
- **Who and what:** screen reader users who search for an address ("Looking up…"), add a report to the map (a spinner for up to 8 seconds) or open the map ("Connecting to the live map…").
- **Criterion:** 4.1.3 covers waiting messages, so this is a narrow miss. The results that follow are spoken.
- **Where:** `mobile/src/components/AddressEntry.tsx:167` and `:200`, `mobile/src/components/AddToMap.tsx:159-161`, `mobile/src/app/(tabs)/map.tsx:477-483`.
- **Smallest fix:** speak each once, only if the wait passes about two seconds, so quick answers stay quiet. **Certain.**

#### S11. PR #294: the new "no report here" line is never spoken
- **Who and what:** a screen reader user in Los Angeles hears the category and the duplicate check. The line they most need, "Fixline can't write reports for Los Angeles yet. Copy the details and file them with MyLA311.", quietly replaces "Checking open city reports nearby…". They find it only by swiping to the end.
- **Criterion:** 4.1.3, narrowly.
- **Where:** `noReportLine` in `mobile/src/app/result.tsx` on the branch.
- **Smallest fix:** add that line to what is spoken when the check settles.
- **What the PR already fixes:** the button that always failed in LA and SD, the duplicate question that led nowhere, the tick box with no purpose, and the spoken instructions about both. From its latest commits the layout is right from the first frame, so focus isn't lost when the check ends. **Certain.**

#### S12. The README's demo GIF plays by itself, for ever
- **Who and what:** people with vestibular or attention difficulties. It runs 25.5 seconds and loops without end (`gif-output.txt`).
- **Criterion:** 2.2.2 Pause, Stop, Hide, for the web page. As far as I know, GitHub adds its own pause button and follows Reduce Motion, but that isn't in the HTML its API returned, so I couldn't confirm it.
- **What is already good:** a still of the same result beside it, a link to the video, and alt text that tells the whole story. No flashing: at most 3 light and dark reversals in a second, where three flashes would be 6.
- **Smallest fix:** use a still that links to the video. **Needs a look in a browser** (step W1).

### Minor

- **M1. Links fade while pressed.** At 60% strength they drop to between 2.68 and 3.25 to 1, under the 4.5 line in 1.4.3 (`mobile/src/components/ui.tsx:600`). It lasts only while a finger is on them, so I don't count it as blocking. Use an underline or a pressed background. Certain.
- **M2. The place card's two buttons can't stack.** On a 320 dp wide Android at 200%, "Report removed" breaks inside "removed" (117 pt of text in 106). Add `flexWrap` (`ClusterCard.tsx:363`). Certain from the sums.
- **M3. Text stops growing at 200%.** That is all WCAG asks, and the owner chose it. At Apple's largest setting React Native reports 357% (`docs/evidence/language-grid-large-text/README.md`), so people who need it get little more than half of what they asked for. The tabs could offer Apple's large content viewer. Certain.
- **M4. No simple way to zoom back out on iPhone.** Tapping a ring zooms in. Zooming out needs a pinch, a two-finger tap or a double-tap and drag. List view covers the task. A "Show all" button would help everyone. Certain.
- **M5. The category picker changes its "Routes to" card silently** when you choose an option (`result.tsx:934-952`). Certain.
- **M6. A +1 may be heard twice on TalkBack:** once as a message, once as the button's new name (`ClusterCard.tsx:78-79`, `:138`). The Copy button already avoids this. Needs a device (step T6).
- **M7. Back leaves the Result screen even when only the category list is open,** and a written report is lost (`result.tsx:779`; there is no Android Back handler). Certain.
- **M8. Some labels are hard to read or hear:** "0/500", "0.97 conf.", "EXIF", "Pipeline", "floor", "DPW". The screen says 0.97 where the voice says 97 percent. Certain.
- **M9. Very long single stops.** About's photo row is 1,007 characters and the third welcome card 1,155, each read in one go. Split them. Certain.
- **M10. Retake shows no pressed look,** because its own background wins (`index.tsx:598`). Certain.
- **M11. "On the map, see it" is announced as "selected",** though it is a button that opens the map (`AddToMap.tsx:159`). Certain.
- **M12. README structure.** It has no top-level heading, the flow diagram has no accessible title or description (Mermaid supports `accTitle` and `accDescr`), and the GIF's alt text would work better as visible text. The other images have good alt text. Certain.

### Already open: do I agree?

| Item | My view |
|---|---|
| #219, key open pushes the notice and list off screen | Agree. Item 1 is wider than written: in landscape at 200% it happens with the key closed (B3, part 2) |
| #230, map key follow-ups | Agree, low. Item 4 needs a device (step L5) |
| #231, an open key hides the totals when a card opens | Agree, low. Nothing a person needs is lost |
| #271, screen reader tests on real phones | Agree. It is the biggest unknown left, and it should now include the pins (B2) |
| Known gaps in `docs/STATUS.md`: language chips not grouped, and closing as soon as you choose; pins close together sharing a tap area; a count badge that takes no tap outside 48 pt; a late location result pulling focus; state words read in the chip's voice | Agree with each, and that each is low. None blocks AA |

## What is right

**Contrast.** 266 pairs measured in light and dark (`contrast-output.txt`). Every resting, selected, placeholder and focused pair passes. The only misses are the 6 pressed links in M1.

| | Lowest that passes | Needs |
|---|---|---|
| Text | 4.58, a pressed filing button in light | 4.5 |
| Text at rest | 4.85, Retry check on the red card in light | 4.5 |
| Call 911, light and dark | 5.38 and 6.16 | 4.5 |
| Text over a photo, worst photo (black photo, light theme) | 5.00 | 4.5 |
| Control borders | 3.08, an unchosen radio while pressed | 3 |
| Empty tick box on the red card | 3.26 | 3 |
| Pins | 4.8 or more between each dot and its rim. Against the map alone two dark-mode colours fall to about 2, and the 2 pt rim solves it | 3 |
| Ring borders on map tiles | 3.13 at worst | 3 |

**Names, roles, states.** Every control's name contains its visible words. Radios, the tick box, tabs, disabled and selected states are set correctly. Decorative icons are hidden. The exceptions are B2, S5 and M11.

**Focus.** The code moves focus on purpose after each of these: a photo is chosen, the location is found or fails, an address is chosen or refused, a language is chosen, a result arrives, identification fails, Retry, opening or closing the category list, "Something else", a report is written, the duplicate check is retried, an emergency, a report added or refused, a card opens or closes, a place disappears, a ring is zoomed, "Report it too", and each welcome step. I found no trap.

**Announcements.** Speech waits behind focus moves, and "Copied" is spoken once per platform. The exceptions are S1, S4, S8, S10, S11 and M6.

**Target size.** Every control is at least 48 by 48. No link sits inside running text.

**Everything else.** The app rotates. Reduce Motion reaches the screen change, the ring zoom and the 911 scroll. Colour never carries meaning alone: pins and the key have a symbol for each kind of work. There are no fixed-height text boxes; the one line limit (the photo's address, two lines) is lifted at large text.

## Every WCAG 2.1 A and AA criterion

"Fail, narrow" means a strict reading isn't met, but I don't count it as blocking. "Pass" means I checked it in the code. The app is judged unless the README is named.

| Criterion | Level | Result | Evidence |
|---|---|---|---|
| 1.1.1 Non-text Content | A | Fail | B1 and B2. Photos, icons and README images are fine |
| 1.2.1 Audio-only and Video-only | A | Not applicable | None in the app. The README's silent recording is described in its alt text |
| 1.2.2 Captions (Prerecorded) | A | Not applicable | No sound anywhere |
| 1.2.3 Audio Description or Alternative | A | Not applicable | No video with sound |
| 1.2.4 Captions (Live) | AA | Not applicable | No live media |
| 1.2.5 Audio Description | AA | Not applicable | No video with sound |
| 1.3.1 Info and Relationships | A | Fail | B1. Narrow: S6 |
| 1.3.2 Meaningful Sequence | A | Pass | Code order matches the screen. The map summary comes before the map (`map.tsx:666-690`) |
| 1.3.3 Sensory Characteristics | A | Pass | "Above" and "below" always come with the thing's name |
| 1.3.4 Orientation | AA | Pass | `app.json` sets `"orientation": "default"`, and no screen locks it |
| 1.3.5 Identify Input Purpose | AA | Not applicable | The address is the problem's, not the person's |
| 1.4.1 Use of Color | A | Pass | Symbols on pins, dots in radios, a tick on chosen rows, a filled icon on the current tab |
| 1.4.2 Audio Control | A | Not applicable | No sound |
| 1.4.3 Contrast (Minimum) | AA | Fail, narrow | Only links while pressed, 2.68 to 3.25 (M1). Lowest at rest 4.85 |
| 1.4.4 Resize Text | AA | Fail | B3 |
| 1.4.5 Images of Text | AA | Pass | None in the app |
| 1.4.10 Reflow | AA | Fail | B3. Elsewhere screens scroll one way only |
| 1.4.11 Non-text Contrast | AA | Pass | Lowest 3.08 |
| 1.4.12 Text Spacing | AA | Not applicable | Neither platform lets a person set it. No fixed-height text boxes |
| 1.4.13 Content on Hover or Focus | AA | Not applicable | None |
| 2.1.1 Keyboard | A | Needs a device | Standard controls; Report was tabbed through on Android in December. Pins may not take keyboard focus, and List view covers them (K1, K2) |
| 2.1.2 No Keyboard Trap | A | Needs a device | No trap in the code. Check Tab inside the note on iPhone (K1) |
| 2.1.4 Character Key Shortcuts | A | Not applicable | None |
| 2.2.1 Timing Adjustable | A | Pass | No time limit on the person. Server waits end with Retry |
| 2.2.2 Pause, Stop, Hide | A | Pass | Only loading spinners move. README GIF: S12, needs a look (W1) |
| 2.3.1 Three Flashes | A | Pass | Nothing flashes. The GIF has at most 3 reversals in a second |
| 2.4.1 Bypass Blocks | A | Not applicable | For sets of web pages. Headings are there |
| 2.4.2 Page Titled | A | Pass | The app and its screens are named. Result's title is weak (S7) |
| 2.4.3 Focus Order | A | Needs a device | Moves are in the code after every change listed above. Most were heard on TalkBack on older builds, none on VoiceOver |
| 2.4.4 Link Purpose (In Context) | A | Pass | "Open MyLA311", "Read the Terms of Use" |
| 2.4.5 Multiple Ways | AA | Not applicable | For sets of web pages |
| 2.4.6 Headings and Labels | AA | Pass | Clear headings and labels. Weak: "Step 2 of 2" (S7) |
| 2.4.7 Focus Visible | AA | Needs a device | Text fields change their border colour. Buttons draw no focus ring of their own and rely on the system's (K1, K2) |
| 2.5.1 Pointer Gestures | A | Pass | List view needs taps only, the card has Close beside its swipe, and rings zoom on a tap. See M4 |
| 2.5.2 Pointer Cancellation | A | Pass | Everything acts when the finger lifts |
| 2.5.3 Label in Name | A | Pass | Each spoken name contains the visible words |
| 2.5.4 Motion Actuation | A | Not applicable | None |
| 3.1.1 Language of Page | A | Needs a device | The app is English only. Which voice reads it on a Spanish phone isn't known (V12) |
| 3.1.2 Language of Parts | AA | Fail on Android | B4. iPhone is right in the code for all six languages |
| 3.2.1 On Focus | A | Pass | Focus alone changes nothing |
| 3.2.2 On Input | A | Pass | Arguable: choosing a language closes the list (known, low) |
| 3.2.3 Consistent Navigation | AA | Pass | One tab bar, one Back |
| 3.2.4 Consistent Identification | AA | Pass | The same action has the same name on each screen |
| 3.3.1 Error Identification | A | Pass | Errors are in text beside the field and spoken. See S8 |
| 3.3.2 Labels or Instructions | A | Pass | Both fields have visible labels, examples and limits |
| 3.3.3 Error Suggestion | AA | Pass | "Check the spelling, or add the city." |
| 3.3.4 Error Prevention | AA | Not applicable | Nothing legal or financial is submitted |
| 4.1.1 Parsing | A | Not applicable | Not web markup |
| 4.1.2 Name, Role, Value | A | Fail | B2. Narrow: S5 |
| 4.1.3 Status Messages | AA | Fail, narrow | Results, errors and saves are spoken. S1, S10 and S11 are not |

## Device checklist

One session on an iPhone and one on an Android phone cover it all. The Simulator has no VoiceOver, so the V steps need a real iPhone. Use one photo with a location in San Francisco. V7 and V8 need a real Claude report, which costs money, so agree on them first. Never tap an "Open" city link through to filing. **Never tap *In danger? Call 911* (on Report and Result since #305) or *Call 911*: each calls 911 for real.**

### VoiceOver, iPhone (default text)
1. **V1.** First open. Hear "Snap a street problem, 1 of 3, heading". Next: the second card's heading. Two-finger scrub: the welcome closes.
2. **V2.** Report, swipe right. Hear "Fixline, heading", "Report, heading", then the photo buttons, then Identify "dimmed" with "Take or choose a photo first."
3. **V3.** Choose a photo. Focus lands on "Finding the location…", "Photo added." is heard once, then focus moves to the address. Change the address: the field has focus. Type a wrong one: the result is spoken once. Cancel: focus is back on the address.
4. **V4.** Identify. Note the first thing heard (S7 expects only "Back. Step 2 of 2"). Then the category heading, "… percent confident", "Checking open city reports…", and the result of the check, each once.
5. **V5.** "Why this route": is "collapsed" ever said (S5)? Open it: "expanded". Change: focus on "What is this?". Pick "Something else": focus on the first new category. Cancel: focus on the category.
6. **V6.** Server stopped, tap Identify. Hear "Couldn't identify this photo" once. Retry: focus on "Identifying…".
7. **V7.** Write a report in each of Spanish, Chinese, Filipino, Vietnamese and Russian. Title and text use that language's voice, and the English copy doesn't. In the language list each name uses its own voice.
8. **V8.** An emergency report. Is "Possible emergency" heard whole? Is anything said twice (S4)? How many swipes to Call 911 (S3)? Don't call. *Added for #305:* also with a card that starts below the part of the screen you can see. On Android the scroll to it takes about 250 ms, as long as the wait before the focus move, so check that focus still lands on the title.
9. **V9.** Map. Hear "Live map loaded…". Swipe past the summary onto the pins: **is each pin named (B2)?** Double-tap one: a card opens with focus on its title. Close: focus on the heading.
10. **V10.** List: each row is named, and the open one says "selected". Can you tell two places of the same kind apart (B1)? With the key open and a card covering the map, no hidden row or pin is reached. Ring: focus on the city, then "Zoomed in on…".
11. **V11.** About, then Privacy, then the Terms link at the end, then Back. Note where focus lands each time. The contact link says "link" and "Opens in your browser."
12. **V12.** Set the phone to Spanish and reopen. Which voice reads the English screens?
13. **V13.** Los Angeles and San Diego Results (typed address). "Call 311, Inside Los Angeles" is heard once. On PR #294's build, is "can't write reports" spoken without swiping (S11)?

### TalkBack, Android
14. **T1.** Repeat V1 to V6 and V10. Two messages in a row must both be heard to the end.
15. **T2.** Pins: each is named, and double-tap opens the card.
16. **T3.** On a fresh Result, is "Identifying…" ever spoken?
17. **T4.** TalkBack's actions menu on "Why this route" offers Expand, then Collapse.
18. **T5.** Back with the category list open: note that the whole Result is lost (M7). Back on a card closes the card.
19. **T6.** Only with permission to write to the live map: tap +1. Is it confirmed once or twice (M6)?

### Largest text (iPhone AX5; Android 200%), both themes
20. **L1.** First, at **default** size on a 375 or 402 pt iPhone: open the language list. Do "English" or "Русский" break mid-word (S9)?
21. **L2.** Largest text, upright: Report, Result, picker, About, Privacy. Nothing cut off or overlapped, no sideways scrolling.
22. **L3.** On its side, Map, open a place card from the list. **Can you see and tap "Same issue? +1" (B3)?** Repeat on the smallest phone, upright.
23. **L4.** On its side, List view, then cut the connection for 8 seconds. Is any row visible under the notice?
24. **L5.** Upright on a 360 x 640 Android: open the key, then a card (#219, #230, #231).
25. **L6.** On its side, make the first map load fail, tap Try again offline. Is the whole message visible?
26. **L7.** An emergency report, upright, on the smallest phone. Is Call 911 on screen without scrolling (S3)?

### Dark mode, keyboard and web
27. **D1.** Dark mode: Report with a white photo and a black photo, Result, picker, the red card, Map with pins over roads and water. Everything readable, every pin symbol clear.
28. **D2.** Reduce Motion on: opening Result, zooming a ring and the 911 scroll don't slide.
29. **K1.** iPhone with a keyboard and Full Keyboard Access: Tab through every screen. A ring is always visible, and Tab gets out of the note.
30. **K2.** Android with a keyboard: the same. The highlight must be visible on black buttons and on the language chips.
31. **K3.** Voice Control and Voice Access: say "Tap Identify", "Tap Change", "Tap Retry check", "Tap List".
32. **W1.** The README on github.com: does the GIF show a pause button, and does it stay still with Reduce Motion on?

## What I did not check
- Anything on a device, simulator or emulator. No speech was heard. Every statement about focus and speech comes from the code, or from the project's own older recordings.
- The project's test suites. I read the accessibility tests and didn't run them.
- Contrast on Google's light map tiles, because I had no measurements. On Apple's tiles I sampled two small committed screenshots of San Francisco. On Android's dark tiles I used the app's own colours.
- Text widths on Android. I measured with Apple's font, so Android figures can be a few points out.
- Bold Text, Increase Contrast, Smart Invert, Switch Control, braille displays, zoom and split screen.
- The system camera, photo picker, permission boxes, and the city websites the app opens.
- The wording of real Claude reports in the five other languages, and whether a phone has a voice for each.
- Reading level, and comprehension by real people. No disabled person has tested this app as far as the repository shows. That would find more than another code review.
- The other documents on GitHub. Only the README was reviewed.

## Files beside this one
- `contrast.py`, `contrast-output.txt`: 266 colour pairs.
- `layout_sums.py`, `layout-output.txt`: the large-text sums.
- `gif_check.py`, `gif-output.txt`: the GIF's length, looping and flashing.
- `readme-rendered.html`: the README as GitHub's API renders it.

**One thing to update:** the README and `docs/STATUS.md` say the redesigned screens haven't had a full review. That stops being true with this one, and the README's "found no blocker" describes the old design.
