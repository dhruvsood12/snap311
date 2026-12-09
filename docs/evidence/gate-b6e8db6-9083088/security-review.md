# Security review: b6e8db6..9083088 (snap311-gate2)

**Method.** I ran the security-review skill, but its built-in diff read the CalHacks checkout, which has no pending changes, so it came back empty. I applied the skill's method by hand to `git -C /Users/dhruvsood/snap311-gate2 diff HEAD` (335 files, 50 of them code or docs). Step 1: I found candidates myself. Step 2: two parallel sub-agents filtered them for false positives. Step 3: I dropped anything scored below 8. Both candidates scored below 8, so neither counts as a finding. I note them below because the brief asked whether the privacy copy matches the code.

## Findings

None.

## Below threshold: privacy copy is incomplete (nothing it says is false)

**1. The note isn't mentioned. Low, filter score 6/10.**
- **Where:** `mobile/src/app/(tabs)/about.tsx:26` and `mobile/src/welcome.ts:14`.
- **Scenario:** The copy says Fixline sends "your photo and location" to its server and to Claude. It leaves out the optional free-text note (`(tabs)/index.tsx:443`, up to 500 characters). The note is sent as `user_note` (`result.tsx:524` → `api/http.ts` → `serve/claude_report.py:146`). Nothing near the note field says it is sent. Claude's `title_en` can reflect the note, and the public live map stores it (`result.tsx:181` → `convex/functions/reports.ts:53`). The copy does say "an English title".
- **Fix:** Change the copy to "your photo, location and any note". Optionally, add a short line under the note field.
- **Files:** about.tsx, welcome.ts, (tabs)/index.tsx.

**2. Location recipients are left out. Low, filter score 4/10.**
- **Where:** the same two lines.
- **Scenario:** The copy names only "its server and Claude".
  - On the phone, `expo-location` geocoding (`location.ts:29`, `:146`) sends coordinates or the typed address to Apple or Google. This happens as soon as a photo is picked or the phone's location is found, before the user taps Identify.
  - On the server, `serve/citydata.py:39`/`:135`/`:169` sends lat/lng to DataSF (data.sf.gov). That request carries no user identity and comes from the server's IP.
  - The welcome card says the location "finds the address and similar reports nearby", and About credits DataSF. So the purpose is disclosed but the recipients are not.
- **Fix:** Add "the phone's map service and the City's open-data API" to the copy.
- **Files:** about.tsx, welcome.ts.

## Checked and cleared

- **Files and storage:** `welcomeStore.ts` uses a fixed filename (`Paths.document/welcome-seen`). No input reaches it, and it only checks existence and creates the file. The photo is sent with the URI the image picker returns, as before.
- **Routing:** `/welcome?from=about` only changes the button labels ("Close"/"Done"). A crafted link can at most show the intro or mark it seen. `/result` reads an in-memory handoff token (`handoff.ts`), so a deep link can't inject a photo URI or a location.
- **`Linking`:** only constant targets: `https://sf311.org`, `tel:911` and `openSettings()`.
- **Data sent:** the server doesn't persist photos (`serve/app.py`), so "doesn't save your photo" holds. The Convex `mapDraft` fields match "category, agency, location, the report's language, an English title, how the decision was made".
- **Native module (`locale-a11y`):** Android-only view props (lang, text, heading, role, checked, disabled) and one `onActivate` event. No methods, file, intent or network access, and no manifest components. `Locale.forLanguageTag` doesn't throw on bad tags.
- **Dependencies:** all 155 new `resolved` entries point to registry.npmjs.org and carry integrity hashes. No new install scripts. Versions only move up (ws 7.5.14/8.23.1, node-forge 1.4.4, cross-spawn 7.1.2, js-yaml 4.3.3, brace-expansion 5.1.4). Unfamiliar names (`noxcturnal`, `agent-cli-detector`) were already in the old lockfile and are pulled in by Expo's own metro-config and CLI. I found no advisory I could establish offline.
- **Secrets:** no keys, tokens or tunnel URLs in the added text. The docs mention only localhost and emulator addresses and local paths. I spot-checked evidence images, not all ~285. They show app UI only.

**Count: 0 high, 0 medium, 0 low. No exploitable issue found. 2 privacy-copy omissions are below threshold (score 4 and 6).**
