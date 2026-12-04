# Fresh WCAG 2.1 AA review of main at 7e6fe1b (Dec 4, 2026)

Independent design:accessibility-review of Report, Result, Map and About, from code (read only), with the evidence JPEGs as a cross-check. **Verdict: AA BLOCKER FOUND.** There is one, S5.

## AA blocker
**1.3.4 Orientation (AA): the app is locked to portrait.** `mobile/app.json:6` has `"orientation": "portrait"` (failure technique F97). Someone with the phone fixed in landscape, for example on a wheelchair mount, gets every screen sideways. Portrait isn't essential to the task.
- Fix: set `"orientation": "default"`, then check landscape on all four screens:
  - the Report photo has `minHeight: 352` (`(tabs)/index.tsx:379`);
  - the place card has `maxHeight: '60%'` (`ClusterCard.tsx:239`);
  - the map Summary overlay at 2x text.
- This is S5, which Civic marked as Dhruv's call.

## Level A failure (confirmed in code; not a task blocker)
**2.5.3 Label in Name, `(tabs)/index.tsx:303-305`.** The visible label "Done" has the accessible name "Close the language list", which doesn't contain "Done", so a Voice Control command like "Tap Done" fails. Picking a language also closes the list, so there's a workaround. One-line fix: name it "Done, close the language list".

## Non-blocking
- **4.1.3** (`result.tsx:786-847`): the duplicate-check outcomes aren't announced, neither the "N open reports… same issue?" prompt nor the "Duplicate check failed" card. The disabled Write button's hint does give the reason.
- **2.4.3**:
  - opening and closing the category picker swaps the view without moving focus (`result.tsx:494-508`, `613`);
  - the Write button disappears when the report arrives; the announcement covers it (`result.tsx:877-920`).
- **1.4.4** (S4, kept by decision): control labels are capped at 1.5x (`Text.tsx:4`, ui.tsx, TabBar.tsx). No content is lost, but a strict auditor could flag it.
- **1.4.10** (`AddressEntry.tsx:153`): the links row doesn't wrap. At AX5, "Use my location instead" and "Cancel" touch. On a 360-dp Android phone at 2x, "Cancel" may overflow (an estimate).
- **Fixed-width labels break mid-word at 2x:**
  - "LOCATIO/N" (`ClusterCard.tsx:256`, 72 pt), confirmed in an AX5 screenshot;
  - "CONFIDENCE" (`ResultParts.tsx:379`, 92 pt), likely.
- **1.3.1** (`ui.tsx:202`): the BrandBar View has the header role but isn't `accessible`, so iOS may not expose it as a heading. The Result screen has no title heading.
- **2.4.3** (`map.tsx:279-345` vs `355-364`): markers come before the "San Francisco" heading and the List toggle in reading order.
- **1.4.1** (`map.tsx:104-121`): the pin agency is shown by colour only (PW blue vs PUC purple). The text is in the card and the list.
- **4.1.3 nits:** "send as text" (`(tabs)/index.tsx:280-283`) and the map finishing loading (`map.tsx:365-370`) are silent.
- **Nits:**
  - the place card isn't modal, so markers behind it are reachable (`ClusterCard.tsx:173`);
  - About's "01"–"05" markers are read as digits (`about.tsx:31`).

## Checked and fine
- **Text contrast** (from theme.ts):
  - chalk 14.8:1 on asphalt, 13.8:1 on tar
  - muted 7.2:1 and 6.7:1
  - faint 5.06:1 and 4.72:1
  - accent 10.9:1, danger 5.9:1
  - primary label 10.9:1, 6.6:1 when pressed
- **Non-text contrast:** borders 5.06:1; pins 6.4–7.3:1; area ring 6.95:1.
- **Names, roles and states** throughout.
- **Announcements:** photo, location, address, classification, abstain, failures, report ready and failed, Copied, Add to map, +1, list/map mode.
- **911 card:** urgent announcement, focus on its title, scroll into view.
- **Map card focus:** in on open, back on close, and Android Back closes it.
- **Touch targets:** all at least 48 pt.
- **Text size:** content text reaches 2x in scrolling containers.
- **Map alternative:** list mode does everything the pins do.
- **Errors** are described in text.

## Not verifiable from code
- react-native-maps marker labels on iOS VoiceOver under Fabric (the evidence suggests yes).
- Android announcing a live region that switches from none to polite in the same render.
- Whether `role="alert"` announces at all.
- Visible keyboard and Switch Control focus (2.4.7).
- Basemap label contrast.
- Landscape, since the app is locked.
- Exact Barlow glyph widths.
