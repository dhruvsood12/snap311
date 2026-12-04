# Design lane: final report (Dec 4, 2026)

S6 merged: dhruvsood12/snap311#76, merge commit 7e6fe1b (head cdbdb24). index.tsx and result.tsx are back with App.

## Merged in the a11y lane (from `gh pr list --state merged`)
| PR | merge | what |
|---|---|---|
| #55 | 47b8e95 | text scales to 200% without clipping (1.4.4) |
| #60 | cf180c8 | screen reader announcements (4.1.3) |
| #62 | ac50dda | section titles are headings (1.3.1) |
| #65 | 50db239 | touch targets at least 48 (2.5.8) |
| #66 | 5aea37d | roles, states and names (4.1.2) |
| #67 | 5fc4a05 | map markers are named buttons, focus moves to the card (4.1.2) |
| #71 | 0f0d292 | clean names for the note field and category options on Android |
| #72 | 1920045 | list of places on the Map tab, named pins on Android (closes S3) |
| #74 | 3915153 | place card fits at AX5 with a visible Close; borders reach 3:1 (B1, S1, S2) |
| #76 | 7e6fe1b | 911 card scrolls into view and takes screen reader focus (S6) |

## S4: chrome text capped at 1.5x (kept, per Civic)
Capped by CHROME_FONT_SCALE:
- PrimaryButton and SecondaryButton labels (ui.tsx)
- BrandBar: FIXLINE, SF and the right label
- TitleBar: the title and the right text
- TabBar labels

All other Text is capped at 2x (Text.tsx DEFAULT_MAX_FONT_SCALE), which meets 1.4.4's 200%. AX5 is about 3.1x.

## S5: portrait lock
Dhruv's call (app.json, 1.3.4). Not changed.

## Lows (non-blocking, from the preliminary review of main; some may have moved since)
1. Language chip list collapses on select, with no announcement, and focus resets (index.tsx, 2.4.3 and 4.1.3).
2. "Something else" expands 13 rows with no announcement or focus move, and the list isn't a radio group (result.tsx).
3. A successful Add to map remounts its button, so focus is lost. The "Added to the live map." announcement covers the status (AddToMap.tsx).
4. The note counter at the limit changes only colour, and maxLength drops input silently (index.tsx, 1.4.1 and 3.3.1).
5. The map has no failure state: "Connecting to the live map…" spins forever offline (map.tsx, 3.3.1).
6. The duplicate-check choices are two toggle buttons, not a radio group (result.tsx, 4.1.2).
7. Fixed label columns break words at AX5: "LOCATIO / N" in the place card (ClusterCard.tsx rowLabel width 72); possibly "CONFIDENCE" in the evidence table (ResultParts.tsx, width 92, unverified).
8. No visible focus style for keyboard or Switch Access users (ui.tsx Pressables). Screen readers draw their own (2.4.7, unverified).
9. The Back button is about 22 dp tall and relies on hitSlop 12. That meets 2.2's 24 px, and 2.5.5 is AAA, so it's a nit.

Code nits for App's final gate: closeCard in map.tsx isn't memoised; after "Report it too", Back on Report exits the app on Android (tab backBehavior).

## For Dhruv's phone run
1. VoiceOver on the 911 card (needs a report Claude flags as an emergency). Check that focus lands on "This looks dangerous. Call 911." and the card is on screen. The focus readout probably cuts the urgent announcement short, so "Possible emergency" may not be heard; "Call 911" should be. VoiceOver was never tested: the Simulator has none, and the Android check used TalkBack.
2. At the largest text size, open a place card on the Map: "LOCATION" wraps as "LOCATIO / N".
3. On Android: Map, open a card, Report it too, then Back on Report. It exits the app instead of going back to the Map.
4. The app is portrait-only (S5).

## Fresh review on main
A fresh design:accessibility-review of Report, Result, Map and About at 7e6fe1b follows; its verdict is sent separately.
