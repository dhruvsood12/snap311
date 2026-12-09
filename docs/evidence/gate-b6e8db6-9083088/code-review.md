# Delta gate b6e8db6..9083088: code review (max)

The code-review skill ran at max, with its subagents, on `git diff HEAD` in /Users/dhruvsood/snap311-gate2. I re-checked every finding below against the code. `tsc --noEmit` exits 0, and `npm test` passes 237 of 237. The docs/evidence notes show no contradictions with the code beyond finding 9.

## Important

**1. important (older bug, not fixed here): "Add to map" comes back after the picker and saves a duplicate.** result.tsx:691, 966
- Scenario: after "On the map · See it", tap Change, then Cancel (or the same category). The button reads "Add to map" again, and tapping it inserts the same report again, because reports:save doesn't dedupe.
- Cause: the picker's `ScrollView key="pick"` unmounts AddToMap and loses its state, while `report` survives.
- Fix: keep the save outcome in Result, reset with `setReport(null)`, and pass it to AddToMap.
- Files: result.tsx, AddToMap.tsx

**2. important: the +1 button resets when someone else reports nearby.** ClusterCard.tsx:228
- Scenario: a card shows "+1 added", and another user saves a report of the same category within 75 m.
  - The cluster re-anchors on the newest report. `followOpened` keeps the card, but `<PlusOne key={cluster.id}>` remounts.
  - The button returns to an enabled "+1 this report", an in-flight +1 loses its announcement, and screen-reader focus on the button drops.
- This is an incomplete fix, not a regression: at b6e8db6 the card closed.
- Fix: key on `opened.report._id`, and update the guard at a11y.test.mjs:690.
- Files: ClusterCard.tsx, map.tsx, a11y.test.mjs

**3. important (older bug): "Also seen on" uses the UTC date.** result.tsx:193
- Scenario: at 18:30 PST on Dec 9, the report tells the city "Also seen on 2026-12-10". This affects every report written after 16:00 PST.
- Fix: build the date from local date parts.

## Nits

**4.** AddToMap.tsx:55; map.tsx:237
- Both new offline checks read only `isWebSocketConnected`.
- Scenario: a socket that dies silently stays "ready" until convex's 60 s inactivity reconnect, so the save spins with no note and the Map tab says "Connecting…".
- Fix: treat a long-pending save as offline.

**5.** AddToMap.tsx:58
- Convex connects lazily, so AddToMap may be what starts the socket.
- Scenario: cold start, Map tab never opened, slow network. A quick tap shows and speaks "No connection" while the phone is online.
- Fix: gate the note on `hasEverConnected`.

**6.** map.tsx:325
- `focusBack(…placeGoneText())` runs even when a newer card was kept, and `open()` never clears `focusTimer`.
- Scenario: place A vanishes, and the user opens B within about 750 ms. The place-gone speech, and possibly a jump to the header, land over B.
- Fix: call focusBack only on a real close, and clear the timer in `open()`.

**7.** index.tsx:115
- Scenario: `tell()` focuses the "outside San Francisco" warning, then queues the same `outsideNote` text, so it is read twice. The "denied" case repeats its first sentence.
- Fix: speak only `typeAddressText()`.

**8.** a11yText.ts:45
- "It's added to the map once you're back online", but the queued save lives only in memory.
- Scenario: the app is killed while offline, the report is lost, and nothing says so.
- Fix: soften the copy, and update announce.test.mjs.

**9.** docs/PHONE_RUN.md:62, 63, 74
- Steps 3 and 4 expect a "GPS" chip, but the chip now reads "Phone".
- Step 13 quotes duplicate-check speech that duplicateCheckText doesn't produce, and leaves out "Checking open city reports…".
- Fix: update the quoted text.

**10.** docs/STATUS.md:321, 310, 346–395
- Line 321 says nothing uses LocaleSpan, but #103 does.
- The Done list stops at #101.
- Items this range fixed are still listed as open.
- This breaks snap311 CLAUDE.md:66.

**11.** welcome.ts:14; about.tsx:26
- The data-use text names only "its server and Claude". Locations also go to the phone's geocoder (Apple or Google; location.ts:29, 146) and to DataSF.
- Fix: name them, and update welcome.test.mjs.

**12. (no current caller)** ui.tsx:193, 175
- A language-tagged SecondaryButton gives the overlay only checked and disabled, so TalkBack loses "selected" and "busy". The spinner also sits outside the hidden row.
- Fix: pass both states to the native view.

**13. (no current caller)** LocaleA11yView.kt:98, 47
- ACTION_CLICK sends no TYPE_VIEW_CLICKED, and `refresh()` sends no content-change event. A tagged control that stays focused won't announce its new state.
- Fix: send both events.

**14. (no current caller)** LangText.tsx:42
- On Android, layout styles land on the inner Text, not on the wrapper.
- Fix: split the layout keys onto the wrapper.

## Known, not re-reviewed
- Result:
  - the picker's focus and "ready" race;
  - focus is scheduled from handlers, not after commit;
  - 911 Cancel or "Use this category" moves focus twice;
  - "Couldn't write the report" bypasses the speech queue;
  - CopyButton's "Copied" doubles the new name;
  - "Identifying…" may not be spoken on Android;
  - LangText's getNativeRef has no guard;
  - `say()` has no live check.
- A tagged SecondaryButton's ref misses the overlay. The review found it again (ui.tsx:151) with nothing new.
- expo 58.1.2 expects react-native 0.88.2, but package.json pins 0.88.1.
- Android Back after "Report it too" exits the app.

**Count: 3 important (1 from this range, 2 older bugs), 11 nits.**
