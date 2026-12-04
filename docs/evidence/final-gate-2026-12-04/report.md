# Snap311 final gate report (App lane), 2026-12-04

Range: `18aaa35..7e6fe1b` for `/code-review max` and `/security-review`. A delta review then covered `7e6fe1b..760c9a8`, and every important finding was re-checked against `084872d` before it was routed. Dispositions are the coordinator's calls.

Final main: `b6e8db6` (b6e8db694f9a11f072c5eedcba9063bb3a176624). The lead's #69 (docs and STATUS) merges after this report and carries the STATUS lines below.

## /security-review

0 high, 0 medium, 0 low.

The skill's own diff ran from the wrong checkout and came back empty, so the reviewing agent applied the skill's method by hand to the gate worktree's `git diff HEAD` (the range minus reports/*.csv, reports/*.json and images). It confirmed the hardening in the range:
- serve/app.py refuses keyless `/report` before any model call;
- the classifier's upload format allowlist;
- Convex rejects NaN coordinates;
- the photo handoff keeps URIs in memory, not in the route.

Convex string caps (item 4 below) came from `/code-review max`, not this review, and were fixed as a security exception.

## /code-review max: important

| # | Finding | Owner | Disposition |
|---|---|---|---|
| 1 | Font-scale caps: body text stops at 2x; chrome (tab bar, title bars, brand bar, button labels including "Call 911") stops at 1.5x. STATUS.md said "text scales to 200%". | App (#55) | STATUS, wording corrected to body 200%, chrome 150%. Whether "Call 911" should reach 200% is on Dhruv's list. Recorded in STATUS through #69. |
| 2 | serve/app.py runs the `/report` rate limiter before the keyless 503, so a keyless tester gets 503 five times, then 429. | Lead | Fixed in `89219e8` (#88): the keyless 503 now comes before the rate limiter. |
| 3 | map.tsx list mode double-counts the bottom inset; a strip of live map under the list takes pans and taps. | Design | Fixed in `2835dc3` (#86): commit `34f38dd` ends the list at the tab bar, and `f52c351` stops the hidden map taking touches in list mode. |
| 4 | Convex `reports:save` caps only title_en and address; other strings are unbounded, so about 17 saves near 1 MiB push the newest-500 clusters read past Convex's 16 MiB limit and the map breaks for everyone. | Lead | Fixed in `b6e8db6` (#87): `save` caps every string, counted in UTF-16 units (display_name and agency 80, language 35, title_en and address 200, model_label and submitted_label 32, model_version 128, per convex/functions/reports.ts:9-17), and refuses a category outside the 17 labels in contracts/categories.json. |
| 5 | A cluster's id is its newest member's id, so a new nearby report closes an open card with no announcement and drops focus. | Lead, Design | STATUS (needs a design choice: a stable id, or re-matching the open card). Recorded in STATUS through #69. |
| 6 | ClusterCard says "Phone's GPS when the photo was taken" for source 'gps', which is wrong for library photos whose location couldn't be read. | Design | Fixed in `2835dc3` (#86, commit `c203b20`): the card now says the fix is the phone's location when the report was made. |
| 7 | result.tsx `mapDraft` sends the address uncut, Convex rejects more than 200 characters, and Add to map's Retry can never succeed. | App | Fixed in `10190de` (#85): `clipForMap` cuts title_en and address to 200 UTF-16 units without splitting a character. |
| 8 | serve/tests: `import serve.app` loads the developer's .env before ENV_PATH is patched, so results depend on the local .env and test order. | Lead | Fixed in `89219e8` (#88): `serve/tests/conftest.py` points `SNAP311_ENV` at a missing file and drops `ANTHROPIC_API_KEY` before any import, and a test checks that it ran. |

Also in range: the `locate()` race (a location for an older photo replacing a newer one), already fixed in `02c93a7` (#81).

## /code-review max: nits

| # | Finding | Owner | Disposition |
|---|---|---|---|
| 9 | AddressEntry Search doesn't cancel the 700 ms debounce, so the lookup and its announcement run twice. | Design | STATUS |
| 10 | "Identifying…" uses only a live region, so VoiceOver hears nothing after Retry; STATUS overstated it. | Design | STATUS |
| 11 | accuracy.test.mjs passes with a null accuracy.json even when final_eval.json exists; latent only. | App | STATUS |
| 12 | result.tsx `revealEmergency` fires again on later layout changes and pulls the user back to the 911 card. | Design | STATUS |
| 13 | STATUS.md misses #65 to #76; PHONE_RUN.md points to a renamed heading and contradicts RELEASE.md on .env. | Lead | Fixed in #69 (head `6e046cd` when this was written), which merges last. |
| 14 | DEMO.md "20,947 photos" cites MODEL_CARD and SPLIT_MANIFEST rather than a reports/*.json (rule 5). The number is right. | Coordinator | STATUS |
| 15 | serve/app.py 400 says "JPEG or PNG" though WebP is accepted. | Lead | Fixed in `89219e8` (#88): the message is now "send JPEG, PNG or WebP". |

## Other gate inputs

- Design's a11y review at `7e6fe1b`:
  - 2.5.3 "Done" link name: fixed in `6b11504` (#80).
  - S5 portrait lock fails WCAG 1.3.4: Dhruv's decision; draft #77 waits on him.
- AddressEntry not-found row name (2.5.3): fixed in `760c9a8` (#78).
- Delta review `7e6fe1b..760c9a8`: 0 important.
  - python-multipart floor: fixed in `afb12e2` (#82, >=0.0.31).
  - Language toggle role and expanded state (S2): fixed in `8b2cad2` (#83).
  - Result picker and report scroll keys, plus the Show/Hide English expanded state (S1): fixed in `084872d` (#84).
  - CI dependency audit: STATUS.
  - opentelemetry ceiling: intentional, in DECISIONS.
- "Report it too" then Back exits the app instead of returning to the map: works as intended (tabs use firstRoute, the Android convention).
- CopyButton keeps the name "Copy…" while it shows "Copied": nit, STATUS.
- From the #85 reviews, for STATUS:
  - the map shows a clipped address with no marker (a `maxLength` on the address field is an option, Design);
  - AddToMap offers Retry even for validation errors that will always fail (pre-existing);
  - #85's AST test checks only the first `return` in `mapDraft`, matches spreads by their text, and accepts any function named `clipForMap`; a shorthand field fails it with a TypeError rather than a clear message (App, test-guard nits).

## Process notes for Dhruv

- The `/code-review max` subagents read two committed eval outputs, reports/probe_bakeoff.json and reports/final_eval.json, which my brief told them to skip. Neither is a sealed input; CLAUDE.md seals only data/test.csv and reports/claude_baseline_ids.csv. Nothing suggests those two were opened, but I can't prove it. Nothing was tuned.
- The review left a stray symlink in the gate worktree. It was removed; the worktree held exactly the 48 reviewed files.
- `/security-review` was applied by hand, as described above.

## Checks

- `scripts/check_all.sh --no-cache` in a detached worktree at `b6e8db6`: RESULT: PASS. verify_data, guard_repo (377 tracked files), guard selftest (181 passed), pytest (97 passed), and `tsc --noEmit` plus `npm test` for mobile and convex.
- CI on main at `b6e8db6` (push): success.
