# Release checklist: Fixline (Snap311)

This checklist is v1.0's. For what came after v2.0, go to [Since v2.0](#since-v20), which is v2.0.1, to [v2.0.2](#v202) and to [v2.0.3](#v203).

Built from `engineering:deploy-checklist`, adapted to this stack. Every line gives its evidence: a command and its output, or a file. A box is ticked only when that evidence is on `main`. An unticked line names who still has to do it.

**Release:** `main` at `2ad1610`. · **Date:** 2026-12-11 · **Prepared by:** Claude (lead session) for Dhruv · **Sign-off:** Dhruv · **Tag:** `v1.0` on `5cb644c` (Dec 11), which adds docs and the UI refresh (#135 to #145) to this release commit (`docs/STATUS.md`, Done).

What changed since earlier release commits:
- **Since `8c86333`** (the Dec 9 release commit), #120 and #122 to #134 merged:
  - #120, docs;
  - #122, the API's 11 MB body limit enforced while a body streams, and the `/classify` read cap;
  - round F's app fixes, #123 to #133;
  - #134 (F-G1), the fixes for the end-of-round gate over `a8d7679..0d72088` (`docs/STATUS.md`, Done).

  `git diff --name-only 8c86333 2ad1610 -- serve convex ml contracts reports` lists only `serve/README.md`, `serve/app.py` and `serve/tests/test_contracts.py`, all from #122. So the Convex functions, the model, the contracts and the committed test outputs are unchanged. Everything else is `mobile/` and docs.
- **Since `720406e`** (the Dec 8 release commit), #102 to #119 and #121 merged:
  - #102 and #104, docs;
  - #103, the Android language tags;
  - the polish round's accessibility fixes;
  - #112's dependency update to the latest Expo SDK 58;
  - #116's first-open welcome;
  - the fixes from the delta gate over `b6e8db6..9083088` and the final accessibility review of `9083088` (`docs/STATUS.md`, Done).

  `git diff --name-only 720406e 8c86333 -- serve convex ml contracts` lists nothing, so the API, the Convex functions, the model and the contracts are unchanged. Everything else is `mobile/` and docs (`docs/`, `DEMO.md` and `DEVPOST.md`).
- **Since `55fd097`**, `git diff --name-only 55fd097 720406e -- serve convex ml contracts` lists:
  - `serve/README.md` (#61 and #88);
  - `serve/requirements.txt` (#79 and #82, dependency pins and floors);
  - `serve/app.py`, `serve/tests/conftest.py` and `serve/tests/test_contracts.py` (#88: a keyless `/report` is 503 before the rate limit, and the tests never load a key);
  - `convex/functions/reports.ts` and `convex/tests/saveValidation.test.ts` (#87: `save` caps every string and checks the category).

  The PRs after `b6e8db6`, #69, #77 and #89 to #101, changed only `mobile/` and docs.

What ships:
| Part | Where it runs | Version |
|---|---|---|
| Model API (`serve/`, FastAPI) | Dhruv's Mac, `127.0.0.1:8000`, MPS, no Anthropic key | `ens2-siglip2-dinov2-s13` (`reports/val_metrics.json: model_version`) |
| Live map backend (`convex/functions/`) | Convex cloud dev deployment; the app reads its URL from `EXPO_PUBLIC_CONVEX_URL` (`mobile/README.md`) | functions from `main` |
| App (`mobile/`, Expo) | Expo Go, from Metro on the Mac; no store build | `main` |

## Pre-deploy
- [x] **CI is green on the release commit.**
  `gh run list -R dhruvsood12/snap311 --branch main --limit 5` gives `2ad1610 completed success` (run 48764084317). `0d72088`, `75626d3`, `4015a8d` and `7d6177b` succeeded before it. Every push to `main` in round F, #122 to #134, succeeded.
  - **Before each release tag:** Set the version in `mobile/app.json` and in `mobile/scripts/policy.test.mjs`. About shows it.
  - **For every release after v2.0:** CI no longer runs on `main` after a merge (`docs/DECISIONS.md`, 2026-12-23). Before each release tag, someone starts one run on `main` by hand: `gh workflow run ci.yml -R dhruvsood12/snap311 --ref main`. The tag waits until that run is green on the commit to be tagged: `gh run list -R dhruvsood12/snap311 --workflow ci.yml --branch main --event workflow_dispatch --limit 1 --json headSha,status,conclusion`. Its `headSha` has to be that commit. The README's badge shows the latest run on `main`, so it then speaks for the release.
- [x] **The full local suite passes on the release commit.**
  `scripts/check_all.sh --no-cache` in a fresh detached worktree at `2ad1610` gives `RESULT: PASS`:
  - verify_data found 0 failures;
  - guard_repo found 0 failures in 773 tracked files;
  - the guard self-test passed 181 of 181;
  - pytest passed 109;
  - `tsc` and `npm test` passed for both mobile (363 tests, 0 failed) and convex (41 of 41).
- [x] **Every change was reviewed.**
  - Each PR since the test run went through the quality bar in the finish plan:
    - a failing test first, for a bug fix;
    - `check_all.sh` at the PR head;
    - an independent review;
    - `/security-review` for `serve/` and `convex/`;
    - green CI.
  - Merges were made one at a time with `--match-head-commit`.
  - #89 to #92 each record in their descriptions `check_all.sh --no-cache` passing at the PR head, CI 3 of 3, and an independent review that approved with nits (`docs/STATUS.md`, Done). #77 records the same at `bd8e21f`, with a review and a scoped re-review that approved with nits. #95 records `check_all.sh --no-cache` passing at `7abef4e` and an independent review that approved, and its CI passed 3 of 3. #96 records `check_all.sh --no-cache` passing at `e7860e7` and an independent review that approved after two changes, and its CI passed 3 of 3. #100 records `check_all.sh --no-cache` passing at `fab04e8` and a review that approved on re-check, and its CI passed 3 of 3. #101 records `check_all.sh --no-cache` passing at `28e9aeb` and a `/code-review high` with no important finding; its findings were fixed in `93f000a` and `28e9aeb`, and it records no re-review. Its CI passed 3 of 3.
  - #103, #105 to #111, #113 to #119 and #121 each record:
    - a mutation check;
    - `check_all.sh --no-cache` passing at the PR head (#105's ran one commit before its final merge of main);
    - at least one fresh review.

    All but #103, #119 and #121 also record tests that failed first. Each merged with green CI, which the merge guard checks live. Eleven of them also record a TalkBack run on the emulator. None records VoiceOver, which the Simulator can't run (each description; the heads are in `docs/STATUS.md`, Done).
  - #112 records `check_all.sh --no-cache` passing at `0c52870`, a fresh review with delta checks after its fixes, both Expo Go smoke runs, and CI 3 of 3. It records no failing test or mutation check, since it changes no app source, only `mobile/package.json` and the lockfile.
  - #122 to #134, round F, each record a mutation check, `check_all.sh --no-cache` passing at the PR head and at least one fresh review. #122, #124, #126, #128 and #129 also record tests that failed first, and #134 records that its welcome and map tests fail on the old code. Each merged with green CI.
    - #124 and #126 to #129 record TalkBack runs on the emulator.
    - #123, #132 and #133 record that host load stopped their device checks, which moved to the phone run. #134's three fixes don't show on a device without forcing them, and its tests run the real effects (each description; the heads are in `docs/STATUS.md`, Done).
- [x] **Final gate: `/code-review max` and `/security-review`.**
  The App session's report: `docs/evidence/final-gate-2026-12-04/report.md`.
  - Ranges: `18aaa35..7e6fe1b` for both reviews, then a delta review of `7e6fe1b..760c9a8`. Every important finding was re-checked against `084872d` before it was routed.
  - `/security-review`: 0 high, 0 medium, 0 low. The skill's own diff ran from the wrong checkout and came back empty, so the reviewing agent applied the skill's method by hand to the gate worktree's diff.
  - `/code-review max`: 8 important findings and 7 nits.
    - Fixed: 2, 8 and 15 in #88 (`89219e8`); 3 and 6 in #86 (`2835dc3`); 4 in #87 (`b6e8db6`); 7 in #85 (`10190de`); and 13, the STATUS and PHONE_RUN wording, in #69.
    - Recorded in `docs/STATUS.md` (then "Final gate findings left open", now "Gate findings left open"): 5, 9, 10, 11 and 12, since fixed in #111, #109, #110, #105 and #110. Nit 14 was recorded there, then fixed in #104. Finding 1 was recorded with the font-cap wording corrected, then fixed in #96 (`e73d308`) after Dhruv approved 200%.
  - Other gate inputs: the design session's review at `7e6fe1b` led to #80 and left S5 to Dhruv, who decided to unlock orientation (#77); the address results' names were fixed in #78; the delta review found no important finding, and its items were fixed in #82, #83 and #84 or recorded (the dependency audit, now Dependabot alerts in Done and the rest under Known limitations, security, in `docs/STATUS.md`; the `opentelemetry-api` ceiling in `docs/DECISIONS.md`). The `locate()` race in range was already fixed in #81.
  - Process note: the `/code-review max` subagents read `reports/probe_bakeoff.json` and `reports/final_eval.json`, which the brief said to skip. Neither is sealed, and nothing was tuned.
  - The App session's checks at `b6e8db6`: `check_all.sh --no-cache` passed, and CI on `main` succeeded.
  - **The delta gate over `b6e8db6..9083088`** (Dec 9): `/code-review max` found 3 important findings and 11 nits (`docs/evidence/gate-b6e8db6-9083088/code-review.md`). `/security-review` found none at confidence 8 or more (`security-review.md` beside it).
    - Fixed: important 1 and 3 in #117 (`7fb5544`), important 2 in #119 (`12e4845`), nit 7 in #118 (`51c1b05`), nits 4, 5, 6, 8 and 11 in #121 (`8c86333`), and nits 9 and 10, the stale `docs/PHONE_RUN.md` and STATUS lines, in the Dec 9 docs update (#120, `a8d7679`).
    - Recorded in `docs/STATUS.md` ("Gate findings left open"): nits 12 to 14, which have no caller today.
  - **The final accessibility review of `9083088`** (`docs/evidence/a11y/review-final-9083088/report.md`): no WCAG 2.1 AA blocker.
    - Items 2, 4 and 5 are fixed in #119, and 3, 7, 9 and 11 in #118 or earlier.
    - Items 8 and 10 are fixed in #121. Item 6 is recorded (`docs/STATUS.md`, Known accessibility gaps).
    - Item 1, the pin colour, is fixed in #125 with a letter per agency. That was the coordinator's call under Dhruv's "you do all work". On Dec 17 he kept the letters, and #151 (`4f13873`) changed P and O to U and H (`docs/STATUS.md`, Done).
  - **The end-of-round gate over `a8d7679..0d72088`** (Dec 11, the App session): `/code-review high` found 2 important findings and 2 nits, all in the design lane (`docs/evidence/gate-a8d7679-0d72088/code-review.md`). `/security-review` found none (`security-review.md` beside it).
    - Fixed in #134 (F-G1, `2ad1610`): important 1, the welcome's close latch letting go mid-navigation; important 2, the map's load and offline news postponed by each cluster update; and nit 4, a "+1 gone" result not remembered across a reopen.
    - Nit 3, a remounted Add to map restarting its waiting-note clock, was recorded as a known gap at this release and fixed after it in #148 (`ea29141`, `docs/STATUS.md`, Done).
- [x] **Security review of all of `serve/` and `convex/`.**
  `docs/evidence/security-review-2026-12-03.md`: no finding at confidence 8 or more. Two observations below the bar were fixed in #58 and #59. The final gate's `/security-review` (above) found no finding at any severity.
  - #122 changed `serve/app.py` since then. The end-of-round `/security-review` cleared `BodySizeLimit` and the `/classify` read cap (`docs/evidence/gate-a8d7679-0d72088/security-review.md`).
- [x] **No known critical bugs.** Ticked on Dhruv's answer "Yes, tick it", with the Android gap below accepted as a known limitation (`docs/DECISIONS.md`, 2026-12-05).
  - Accepted as a known limitation: the design session's final accessibility review of `988869b` (`docs/evidence/a11y/review-final-988869b/report.md`) counts 3 WCAG 2.1 AA blockers. #96 fixed the first and #95 the second (below). The third stays open in part:
    - 3.1.2 on Android. React Native 0.88 implements `accessibilityLanguage` on iOS only. #103 (`92cdb36`) adds a native view that tags the report text and the chips with a `LocaleSpan`, but only in a dev or store build. In Expo Go nothing carries a tag.
    - Even in a dev build, TalkBack on Android 14 and later reads a whole item in the window's locale (`docs/STATUS.md`, Known limitations).
    - Dhruv accepted the gap for this release (`docs/DECISIONS.md`, 2026-12-05), then chose to merge #103 with touch fixed (2026-12-08).
  - Fixed: a chunked upload skipped the API's 11 MB body limit, and `/classify` read the whole upload before its 10 MB check. #122 (`56311cd`) enforces the limit while the body streams, with tests written first and a live run: a 50 MB chunked upload is refused after about 13 MB (#122's description).
  - The end-of-round gate's important findings are fixed in #134: a welcome close that could navigate twice under load, and the map's load and offline news postponed by each cluster update.
  - The fresh accessibility review of `9083088` finds no AA blocker. The delta gate's important findings are fixed: an Add to map that could save the same report twice (#117); "+1 added" resetting on a regroup (#119); and "Also seen on" using the UTC date (#117).
  - Fixed: the secondary Copy button showed "COPIED" for 2.5 s while its name stayed "Copy details for the city", so "Tap Copied" in Voice Control found nothing (WCAG 2.5.3, Level A). It was the one Level A blocker in the design session's fresh accessibility review of `4768cc8` (`docs/evidence/a11y/review-4768cc8/report.md`, blocker 1). #100 (`b30db5c`) names it "Copied. Copy details for the city" while copied, with a parser-based guard test and screenshots in `docs/evidence/a11y/copied-name/`.
  - Fixed: button, tab, title bar and brand bar text, including "Call 911", stopped at 150% (WCAG 1.4.4, the final review's blocker 1, S4). Dhruv approved 200%, and #96 (`e73d308`) raises the cap to 2 and lets PrimaryButton labels and the title bar's title wrap, with source guards and 46 screenshots, at the default size in portrait and at AX5 in portrait and landscape, in `docs/evidence/a11y/chrome-text-200/`.
  - Fixed: the app was locked to portrait, which fails WCAG 1.3.4 (AA), per the design session's reviews of `7e6fe1b` and `d028c46`. Dhruv decided to unlock it, and #77 (`988869b`) follows the device orientation, with source guards and screenshots of all four screens in landscape in `docs/evidence/a11y/orientation/`. The final review verifies it. Android landscape is a phone-run check (`docs/PHONE_RUN.md`, §4 step 15).
  - Fixed: on iOS the tab bar's roles mapped to no trait, so VoiceOver read a tab as "Selected, Report", with no role (WCAG 4.1.2, Level A). #89 (`8c41e58`) makes each tab a button inside a tab bar on iOS, with a source guard and screenshots in `docs/evidence/a11y/tab-role/`.
  - Fixed: a selected button, such as Same issue or a language chip, was shown by colour alone (WCAG 1.4.1, Level A). #90 (`b3b5dd3`) adds a check mark, with a source guard and screenshots in `docs/evidence/a11y/selected-mark/`.
  - Fixed: the duplicate check's result and its failure were silent to screen readers (WCAG 4.1.3). #91 (`c7857a2`) announces both, with tests written first and screenshots in `docs/evidence/a11y/duplicate-announce/`.
  - Fixed: a translated report and the language chips had no language tag, so VoiceOver read them with the device's voice (WCAG 3.1.2). #92 (`4184a62`) tags them, with source guards and screenshots in `docs/evidence/a11y/language-of-parts/`.
  - Fixed: language names in their own script inside English text, such as "Report in 中文", were read by the English voice (WCAG 3.1.2, the final review's blocker 2). #95 (`7fbd397`) names them in English there, such as "Report in Simplified Chinese", and keeps the chips native and tagged, with a behaviour test, source guards and screenshots in `docs/evidence/a11y/language-names/`.
  - Fixed: a typed address over 200 characters made Add to map fail every time, Retry included (final-gate finding 7). #85 (`10190de`) clips the map's copy, with a parser-based guard test.
  - Fixed: `reports:save` capped only two strings, so about 17 saves of about 1 MiB each could break the live map's query (final-gate finding 4). #87 (`b6e8db6`) caps every string and checks the category, and it is pushed to the dev deployment (below).
  - Fixed: the API answered a keyless `/report` with 429 after five 503s (final-gate finding 2). #88 (`89219e8`) checks for the key before the rate limit.
  - Changed in v2.0.1 (#275, issue #250): `/report` now has a per-client bucket, checked before the key. With the defaults, a keyless server answers 503 for the first 10 `/report` calls a minute per client, then 429 with `Retry-After`. The app shows the same "Couldn't write the report" card with a Try again button for both. Only its opening line differs: "The report writer isn't available right now." for the 503, and "Too many reports right now. Try again later, or copy the details below." for the 429 (`reportFailure` in `mobile/src/app/result.tsx`). The app doesn't read `Retry-After`.
  - Fixed: the language list's "Done" link was named "Close the language list", a WCAG 2.5.3 (Level A) failure. #80 (`6b11504`) names it "Done, close the language list", with a parser-based guard test.
  - Fixed: the address results' names didn't start with their visible text (WCAG 2.5.3, Level A), and at AX5 Result's error state hid Retry and "Back to the photo" (WCAG 1.4.4). #78 (`760c9a8`) fixes both, with screenshots in `docs/evidence/a11y/result-scroll/`.
  - Fixed: Retake while a location was still being found could let the older photo's location overwrite the new one's and misroute the report (final-gate finding a). #81 (`02c93a7`) drops stale results, with a parser-based guard test.
  - Fixed: at AX5, a map card for a place with several reports was taller than the screen, so its title and Close were off-screen (WCAG 1.4.4 and 2.1.1). #74 (`3915153`) caps the card and keeps Close and the title in a fixed header, with screenshots in `docs/evidence/a11y/card-ax5/`.
  - Fixed: TalkBack read every map pin as "Unlabelled" on Android (WCAG 4.1.2). #72 (`1920045`) names the pins and adds a list of places, with TalkBack transcripts in its description and screenshots in `docs/evidence/a11y/map-list/`.
  - Fixed: a GPS fix outside SF wasn't flagged. It was reproduced on Android and fixed in #63 (`eacd79e`), with tests written first and emulator screenshots in `docs/evidence/android/outside-sf/`.
  - Mitigated, not reproduced: the camera needing a second tap after the first permission grant. Under stress the app showed nothing for up to 7.0 s before the permission dialog. After Allow it showed nothing for 0.35 to 1.8 s. A second tap in those waits hit the `picking` guard and was dropped. #101 (`720406e`) shows a spinner on Take photo and Choose photo from the tap until the picker returns, and on Retake while a picker it opened is opening, with tests written first and emulator screenshots in `docs/evidence/android/camera-busy/`. The first tap opened the camera in all 10 emulator runs before the fix, so the sighting itself is still not reproduced. Dhruv decides whether that closes it (`docs/STATUS.md`, Next).
- [x] **Data migrations: none in this release.**
  - The deployed Convex functions match `main` at `b6e8db6` (pushed after #87, below). `git diff --name-only b6e8db6 2ad1610 -- convex` lists nothing, so they match `2ad1610` too. `npx convex function-spec` lists `reports.js:clusters`, `confirm`, `listRecent` and `save` as public, and `seed.js:clear` and `demo` as internal. That is the same set as `export const ...` in `convex/functions/*.ts`.
  - `convex/functions/schema.ts` is unchanged since `717d471`.
- [x] **Configuration (no feature flags).**
  - The shared API starts from the `api-real` launch config: `CLASSIFIER=model`, `MODEL_ARTIFACT_DIR=artifacts/ens2-siglip2-dinov2-s13`.
  - `ANTHROPIC_API_KEY` is unset, and `SNAP311_ENV` points to a missing file, so the API never loads a key.
  - Report limits are the defaults: 5 per IP per 10 minutes, 30 per hour, 100 per day (`serve/app.py: REPORT_LIMIT_DEFAULTS`). `TRUST_CF_CONNECTING_IP` is off.
- [x] **The model artifact is the released one.**
  `shasum -a 256` of `member_0.pt` and `member_1.pt` match the `val-logits` release digests (`gh api repos/dhruvsood12/snap311/releases/tags/val-logits`):
  - `member_0.pt`: `8f96ae1b…`
  - `member_1.pt`: `266a4a94…`
- [x] **The sealed test outputs are intact.**
  `shasum -a 256 -c artifacts/final-eval-2026-12-02/SHA256SUMS` gives `OK` for all six committed files. `post_hoc` is false in each output (`reports/final_eval.json`, `reports/claude_baseline.json`). `git diff --name-only 8c86333 2ad1610 -- reports` lists nothing, so no committed output has changed since the Dec 9 release.
- [x] **No secrets in the repo.**
  - `python3 scripts/guard_repo.py` reports 0 failures.
  - The report client authenticates only with `ANTHROPIC_API_KEY` (#49), and the shared API runs without it.
- [ ] **Anthropic spend ceiling.**
  The key's Console workspace has a spend limit. Owner: Dhruv.
- [x] **Rollback plan written** (below).

## Deploy
- [x] **Model API restarted on the release commit, then smoke-tested.**
  - The API was restarted on `89219e8` after #88, and the smoke tests below ran then. `git diff --name-only 89219e8 b6e8db6 -- serve` lists nothing.
  - It was restarted again on main `d028c46` after #69. The main checkout fast-forwarded to `d028c46` at 21:07:48 UTC, and the listener on 127.0.0.1:8000 started a second later (`git reflog`, `ps -o lstart`). `lsof` showed its working directory was that checkout, and `/health` returned the line below.
  - `git diff --name-only d028c46 720406e -- serve ml contracts` lists nothing. #77 and #89 to #101 changed only `mobile/` and docs, so none of them needed a restart.
  - The API had stopped by Dec 8. It was started again on 2026-12-08 at 23:14:34 UTC (`ps -o lstart`) from the main checkout (`lsof`), which was then at `4768cc8` (`git reflog`), and `/health` returned the line below.
  - That checkout is now at `8c86333`. `git diff --name-only 720406e 8c86333 -- serve ml contracts` lists nothing, so the running process serves the release's API code without a restart.
  - On 2026-12-09 the lead ran the smoke tests below again against it, and every endpoint gave the same status code (#120's description records the run). This time, `/classify` took 4.78 s on the first request (the process had been idle) and 0.17 s warm, and `/context` took 0.82 s. Three keyless `/report` calls all returned 503.
  - **After #122** it was restarted on `56311cd`. The main checkout fast-forwarded to `56311cd` at 19:04:15 PT on 2026-12-10 (`git reflog`), and the listener on 127.0.0.1:8000 started at 19:04:17 (`ps -o lstart`), from that checkout (`lsof`). `git diff --name-only 56311cd 2ad1610 -- serve ml contracts` lists nothing, so it runs the release's API code.
  - On 2026-12-11 at 02:18 PT the lead ran the smoke tests below against it again, with the same status codes. `/classify` took 0.19 s and 0.15 s warm, and `/context` 2.05 s. Three keyless `/report` calls all returned 503. A chunked 50 MB `/report` got 413 `too_large` after 12,992,863 bytes, in 0.009 s, with `connection: close` (#122).
  - `/health` returns `{"status":"ok","model_version":"ens2-siglip2-dinov2-s13","num_classes":17,"report_ready":false}`.
  - `/classify` with a JPEG returns 200, in 0.28 s for the first request after the restart and 0.14 s warm. An EPS upload returns 400 `could not read the image (send JPEG, PNG or WebP)`.
  - `/context?label=sidewalk_defect&lat=37.7793&lng=-122.4193` returns 200, in 5.06 s just after the restart and 0.92 s later, with live DataSF data. An unknown label returns 400.
  - Nine valid `/report` calls in a row without a key all return 503, the last in 0.001 s, and none builds a client. Before #88 the sixth returned 429.
- [x] **Convex functions pushed from `main`, then checked.**
  - `npx convex dev --once` from a clean checkout of `main` at `b6e8db6`, after #87, gave `Convex functions ready!` on 2026-12-04 at 20:35 UTC. `npx convex function-spec` then listed `reports.js:clusters`, `confirm`, `listRecent` and `save` as public, and `seed.js:clear` and `demo` as internal.
  - The caps run inside `save`, so the spec doesn't show them. A call that every version refuses, an unknown category with a 201-character `title_en`, got "text field is too long" before the push and "unknown category" after it, so the new code is live. It wrote nothing: `listRecent` shows no such row.
  - The demo seed writes rows directly, and all its values fit the caps, so it was not rerun.
  - `git diff --name-only b6e8db6 8c86333 -- convex` lists nothing. Every PR since #87 changed only `mobile/` and docs, so the deployed functions still match `main`.
- [x] **Key flows checked on Android.**
  On emulator `fixline_pixel`, against the shared keyless API and the dev Convex deployment, these all passed:
  - the language picker;
  - Identify;
  - Back while classifying;
  - the 503 report path;
  - Copy details;
  - Open sf311.org;
  - the map.
  Evidence: `docs/STATUS.md`, the Android pass.
  - After #112's dependency update, the App session's Expo Go run on `fixline_pixel` at `0c52870` passed capture, Result through to the mock report, the Map and About, with no JS errors. The top insets match main (`docs/evidence/deps-112/android/`).
  - TalkBack runs on the Android emulator passed:
    - #103's chips and report text, on a dev build;
    - #107's roles;
    - #108's Report focus;
    - #110's Result focus, on a dev build;
    - #111's card Close;
    - #113's Map order, offline state and load announcement;
    - #114's Add to map outcomes;
    - #116's welcome;
    - #118's photo focus;
    - #119's Report it too focus and Back;
    - #121's place card rows, each read as one stop;
    - in round F: #124's report held during the picker and the new Copied name, #126's duplicate radios, #128's language chips on the existing dev build, and #129's focus moves through `moveFocus`, in Expo Go and on that dev build. #127's run found that a TalkBack double tap on the map doesn't reach the app, so the card closes with Close or Back there.

    #125's pin letters and #131's rings were also checked on Android at font scale 2.0 (`docs/evidence/a11y/pin-letters/`, `area-rings/`).

    Each PR's evidence folder is under `docs/evidence/a11y/` (`docs/STATUS.md`, Done).
- [x] **Key flows checked on the iOS Simulator.**
  Each was run on the iPhone 17 Pro Simulator in Expo Go, on the branch of the PR that changed that screen:
  - Identify, the result and the keyless report path: #60. Its screenshots are in `docs/evidence/a11y/60-announcements/`.
  - The result and the map, at the default size and AX5: #62 (`docs/evidence/a11y/headings/`).
  - Capture, the map with a cluster card, and the result, before and after: #65 (`docs/evidence/a11y/touch-targets/`).
  - Capture, the language picker, the category picker and the result, at the default size and AX5: #66 (`docs/evidence/a11y/roles-labels/`).
  - The map pins at the default size and AX5: #67 (`docs/evidence/a11y/map-markers/`). The open cluster card wasn't reached, because simulated touches didn't select a pin.
  - About, with the test numbers from `reports/final_eval.json`: #52. Its screenshot is kept outside the repo.
  - The tab bar, the selected check mark, the duplicate check, and the language chips with a Spanish mock report, at the default size and AX5: #89 to #92 (`docs/evidence/a11y/tab-role/`, `selected-mark/`, `duplicate-announce/` and `language-of-parts/`).
  - Report, Result, Map and About in landscape, and again in portrait at #77's final head, at the default size and AX5: #77 (`docs/evidence/a11y/orientation/`). Pin taps didn't register in the Simulator in either orientation; List mode opened the same card.
  - The English language names on Report and Result with 中文 chosen, at the default size and AX5, and the Report row in landscape: #95 (`docs/evidence/a11y/language-names/`). The Map card was checked only with a seeded English report, which reads "English" before and after #95.
  - Every screen with button, tab and title bar text at 200%, including the 911 card, loading and error, at the default size in portrait and at AX5 in portrait and landscape: #96 (`docs/evidence/a11y/chrome-text-200/`).
  - After #112's dependency update: capture, the category picker, the routed result, the mock report, the Map with its list and a place card, and About. The run used Metro with its cache cleared, at `0c52870` (`docs/evidence/deps-112/ios/`).
  - The polish round's and the delta gate's screens, on each PR's branch, most at both the default size and AX5, in `docs/evidence/a11y/`:
    - `result-parts-polish/`, `textlink-role/`, `report-tab-focus/`, `targets-reflow/` and `result-focus/`;
    - `map-card-list/`, `map-status/`, `add-to-map/` and `large-text-labels/`;
    - `welcome/`, `focus-landscape/` and `card-rows-welcome-wait/`;
    - round F's `pin-letters/`, `map-status-followups/` (read against the live map) and `area-rings/`.
  - Screen-reader speech: TalkBack 16 on `fixline_pixel` spoke three of #60's announcements (photo added, location found and the result), #62's headings, #66's roles and labels and #67's focus moves, but read every map pin as "Unlabelled" (`docs/STATUS.md`, the TalkBack pass; `docs/evidence/a11y/talkback-2026-12-04/`). After #72, TalkBack read the pins and the list rows by name (`docs/evidence/a11y/map-list/`). VoiceOver can't run in the Simulator, so the phone run checks it (`docs/PHONE_RUN.md`, §4 step 13).
- [ ] **A physical phone run** (`docs/PHONE_RUN.md`). Owner: Dhruv.
- [x] **One real Claude report in the app.** Dec 11, under Dhruv's "Yes, up to 3": two reports in the iOS Simulator, before and after the UI refresh. The second was the v1 README demo, which #286 and #290 replaced (`docs/STATUS.md`, Done).
- [x] **No server errors after the smoke tests.**
  `preview_logs` for `api-real` on `89219e8` showed no errors or tracebacks, and on `56311cd` it shows none either. The only 5xx responses are the expected 503s from the keyless `/report` smoke test.

## Post-deploy
- [x] **Release notes.** `docs/STATUS.md` (Done, with SHAs) and `docs/DECISIONS.md` (2026-12-02 to 2026-12-10).
- [x] **Stakeholders told.** Each merge SHA goes to the coordinator session. Dhruv gets the definition-of-done report from the coordinator.
- [x] **No open PRs, except ones waiting on Dhruv.** `gh pr list --state open` lists none besides this checklist's own PR. Since `8c86333`, these merged:
  - #120 as `a8d7679`, #122 as `56311cd`, #123 as `76c6ac3`, #124 as `d197eac` and #125 as `533cf72`;
  - #126 as `a73aa76`, #127 as `df14895`, #128 as `835e24e`, #129 as `8e0c2fb` and #130 as `7d6177b`;
  - #131 as `4015a8d`, #132 as `75626d3`, #133 as `0d72088` and #134 as `2ad1610`.

  Between `720406e` and `8c86333`, these merged:
  - #102 as `eb45d56`, #103 as `92cdb36`, #104 as `f505468`, #105 as `c79fab3` and #106 as `fb6ca3e`;
  - #107 as `5db0fe9`, #108 as `cf5f2cc`, #109 as `f400174`, #110 as `cbacdc4` and #111 as `99a3e95`;
  - #112 as `76a290d`, #113 as `ec86050`, #114 as `02cffda`, #115 as `3e05776` and #116 as `9083088`;
  - #117 as `7fb5544`, #118 as `51c1b05`, #119 as `12e4845` and #121 as `8c86333`.

## Rollback triggers
Roll back, or stop the shared API, if any of these happens after a deploy:
- `/health` is not `ok`, or its `model_version` is not `ens2-siglip2-dinov2-s13`.
- `/classify` returns a 5xx for a valid JPEG, or a warm request takes over 5 s. The measured time per image is 159.3 ms (`reports/parity_ens2-siglip2-dinov2-s13.json: timing.batched_ms_per_image_all_members`).
- Without a key, `/report` answers a valid request with anything but 503, or 429 once a caller passes the limit for a minute (#275). Any other answer would mean it is trying to spend.
- The map takes a write without its key: `reports:save` or `reports:confirm` stores anything, or the map service's own `/map/save` answers anything but 403 to a call without the key.
- `/map/save` on the API accepts a non-finite number, a string over its cap or an unknown category, or the Convex write-limit tests fail.
- `/report` or `/classify` takes a body over 11 MB, declared or chunked, without answering 413 `too_large`.
- `scripts/check_all.sh` or CI fails on `main`.

## Rollback steps
1. Revert the PR with `git revert`, through a PR. Never push to `main`, force-push or rewrite history (`CLAUDE.md`).
2. API: once the revert is merged, run `git pull --ff-only` in the main checkout. Then stop the API and start it again from the repo root, without a key as before: `unset ANTHROPIC_API_KEY && SNAP311_ENV=/nonexistent CLASSIFIER=model MODEL_ARTIFACT_DIR=artifacts/ens2-siglip2-dinov2-s13 python -m uvicorn serve.app:app --host 127.0.0.1 --port 8000 --no-access-log --no-proxy-headers` (behind a Cloudflare tunnel the flags differ, see `serve/README.md`). With `SNAP311_ENV` pointing at a missing file, the API reads no settings file, so it can't spend on Claude. It gets no `MAP_CONVEX_URL` and `MAP_WRITE_KEY` then either: pass both in the same way if Add to map should work. Repeat the smoke tests above. A restart cuts any request in flight. The app keeps its state, and Retry works (`docs/STATUS.md`, the Android pass).
3. Convex: once the revert is merged, push the functions from `main` again. Then check that `npx convex function-spec` matches the source.
   - **Going back to before #343** takes the 7 demo reports off the map once they are over 90 days old, from about January 22, 2027. They're hidden at once, and the next daily job, at 11:00 UTC, deletes them. The privacy policy says that they stay, so only Dhruv decides it. Export the map first.
   - **Going back to before #251** opens the map to writes from anyone again, so only Dhruv decides it. The lead tried these steps twice on December 24, 2026, on a local copy, never on the live map, and the entries stayed:
     - Empty `MAP_AREA_CITIES` and restart the API.
     - Before you push the older functions, add `area: v.optional(v.string())` to the `reports` table in their `convex/functions/schema.ts`. Without that line, Convex refuses them while any stored entry has an area name, and the new ones stay live.
     - Empty the `writeRequests` table by hand. The privacy policy says that its records stay for about a day, and nothing deletes them any more.
     - What it breaks: today's app can't add to the map. The demo marks go, and demo reports group with real ones again. Never run the older `npm run seed:clear` afterwards, because it deletes the demo reports too.
4. App: restart Metro from the reverted checkout and reload Expo Go.
5. **The way back by tag.** To run the previous release without waiting for a revert, check out its tag in the main checkout, with no uncommitted changes, and restart the API with step 2's command, without the pull. From v2.1 that is `git fetch --tags`, then `git checkout v2.0.3`. `git checkout main` comes back. This changes nothing on Convex or on `main`.

## Since v2.0
v2.0 was tagged on Dec 21 2026 on `a23cfc7`, and its own notes are on the [release page](https://github.com/dhruvsood12/snap311/releases/tag/v2.0). This section covers what merged after it and is in v2.0.1: everything up to `0e8bc3e`, the merge of #330 (`git log --first-parent --oneline v2.0..0e8bc3e`), and then the live map's pull request (#340), which contains #323, and after it #342, with the server fixes for #302, #315, #322 and #328, called "the server fixes" below, and the map's fix for #335. What came after #342 and is in v2.0.1 changes only documentation, pictures, the script that draws the README's charts, the version number that About shows, and two fixes in the app, both of the late 911 alert: it could come up twice on Android, and a finger that was typing could press its buttons. The one exception is the server's new check of San Francisco reports for web addresses and phone numbers (#252). All of it is what v2.0.1 has on top of v2.0. The rest of California (#263) and the size limit for photos (#377) aren't in v2.0.1. They're in [v2.0.2](#v202), below. The date, the commit and the notes of each version are on the [releases page](https://github.com/dhruvsood12/snap311/releases).

**What was checked for v2.0.1 before its tag** ([STATUS](STATUS.md), under "Now", has the details):
1. the live map, with a look at the Map tab in the iPhone Simulator: passed;
2. the late 911 alert on Android, and TalkBack reading the Call 911 card's title, both on the emulator: passed;
3. VoiceOver reading that title on Dhruv's iPhone: passed, as Dhruv reported on December 28, 2026. Their message also names "the iphone check" as passed, and doesn't say what that covered.
4. the late 911 alert while someone is typing, with its fix `b538ffb`, in Expo Go on one iPhone Simulator and one Android emulator: passed. No built app and no real phone was tried.

The commit that gets the tag also has to pass one CI run on `main`, started by hand (Pre-deploy, above).

**Only some of the changes to the app's screens listed here have been seen on a device** (#332). On the iPhone Simulator: the Call 911 card and the late 911 alert, taps on map pins, the cards of demo reports, the map's key folding when a card opens, and Los Angeles and San Diego without *Write my report*. On the Android emulator: the late 911 alert. On both, the alert was checked again with its last fix. Screen readers were heard reading one thing, the title of the Call 911 card: TalkBack on an Android emulator, and VoiceOver on Dhruv's iPhone ([what was seen and heard](evidence/v2/ios-911-2026-12-24/README.md)). The rest rests on tests and reviews.

**The report writer's default model is still Claude Opus 5.5** (`MODEL` in `serve/claude_report.py`).

### For people using the app
- **Danger and 911.**
  - #330: a link, *In danger? Call 911*, is on the Report screen and at the end of Result, in every city. When Claude flags a danger, the Call 911 button comes right after the card's title (#305).
  - #321: while Result is open, a possible emergency is always shown, even if the category list was open or the category had changed (#304).
  - #325: if you went back before the warning came, the phone shows its own alert, on whatever screen you're on (#317). On Android, #317 needed one more fix: the alert could come up twice, the first time after the app was opened. That fault was found and fixed on December 24, before the release, so it's in neither v2.0 nor v2.0.1. The same goes for another one: at the largest text size on iPhone, the alert's buttons could come up where the keyboard's keys had just been. Now, if the keyboard is open or the cursor is in a text field, a press in the first 2.1 seconds doesn't count, and the alert comes again. A warning can still be missed if Fixline is closed or in the background, and in a few rare cases while it's open, one of them found after the release (#379; `docs/STATUS.md`, Known limitations).
- **Los Angeles and San Diego.** #294: the app no longer offers *Write my report* there, which failed only after the photo was uploaded. It goes straight to copying the details and the city's own link (#241).
- **The map.** #318:
  - pins have a name for screen readers on iPhone;
  - the list says how long ago a report was added;
  - at the largest text, a place card's details and buttons can be reached again (#307).
  - **After #318: opening a place card folds an open key (#335),** so the map stays visible above the card, and the key comes back when the card closes. Before, the card hid the whole map. The iPhone Simulator has shown it ([December 24, 2026, 05:13 to 05:19 UTC, at `6ed966c`, by a Claude agent](evidence/v2/ios-911-2026-12-24/README.md#part-3-the-key-fold-and-the-bubble)). The pins move up as the key folds. On a phone as small as 360 x 640 the card may still cover the map.
  - **With a card open, the notice that the map isn't updating can now be seen** (#335). Only the app's tests show that.
  - **Still open:** a place's own pin is usually hidden behind its card (#336).
- **Report and Result.** #330: Back closes an open category list and keeps the written report. Screen readers now hear why a report failed. Long language names no longer break inside a word.
- **San Francisco's reports.**
  - #252: web addresses and phone numbers that Fixline recognizes are cut before you read the report, except sf311.org, 311 and 911. Where it can't tell a contact from a word, a note replaces the whole title, description or next steps. If an emergency report has a number or link in it, fixed safety words replace the whole description. Some contacts still get through ([SECURITY.md](../SECURITY.md#not-protected-yet)). The filter is in the server, so the app doesn't change.
  - #295: the prompt no longer tells Claude to turn down problems on private property. No evaluation has tested that on Claude Opus 5.5.
- **The privacy policy.**
  - #289: it says how long Anthropic usually keeps what a report sends it.
  - #312: it no longer says that our server keeps nothing. The server keeps IP addresses in memory for about a day, and longer on a quiet server.
  - #283: it drops a caveat about Expo Go that v2.0's device pass made unnecessary.
  - The live map's pull request: it lists every kind of address lookup that the app sends to Apple or Google (#226).
- **From January 1, 2027, no check for existing reports in Los Angeles** until the city publishes its 2027 dataset and Fixline has it. The app says that it couldn't check (#240).
- **Accessibility.** #308: the README and STATUS say that the redesigned app doesn't meet WCAG 2.1 AA yet.
  - **Someone who can't see the map still can't tell where a report on it is** (#306). The accessibility review of December 23 counts this among the things that keep the app from meeting WCAG 2.1 AA.

### The live map
**Live since December 24, 2026, from `e9c4472`.** What was checked, and the results, are in [STATUS](STATUS.md#live). The live map's pull request brings:
- **Writes go only through Fixline's server (#251).** The map takes one only with a key that the server holds, so its address alone no longer lets anyone add a pin or a +1. The server limits each caller and all callers together ([serve/README.md](../serve/README.md), Live-map writes).
- **What that doesn't stop:** a script that calls the server directly can still add false pins, within those limits. There is still no sign-in.
- **A repeated Add to map or +1 counts once,** so a retry after a lost connection can't add a second pin.
- **An older copy of the app can't add to the map any more.** It says that the map can't take the report.
- **An entry can name the area it is near (#306, #320),** for people who can't see the map. It is off until `MAP_AREA_CITIES` turns a city on, and only San Diego can be turned on today. Only San Francisco reports can be added to the map, so no entry made in the app gets a name that way.
- **The map marks its 7 demo reports (#333).** Their cards say that Fixline made them up, and the list, the pin names and the totals call them demo reports. A demo never shares a pin with a real report, and its card has no +1 and no *Report it too*. The iPhone Simulator has shown it, with made-up places (#332). The live map has given all 7 with the mark since December 24, 2026.
- **For whoever runs the server:** set `MAP_CONVEX_URL` and `MAP_WRITE_KEY`, or Add to map and +1 answer 503. `npm run seed:clear` no longer deletes the map's demo reports (#296).

### For whoever runs the server
- **You may have to change a setting.**
  - The server fixes: the API doesn't start until `CLASSIFIER` names what answers `/classify`: `model`, or `stub` for made-up answers in development (#315). Without the setting it used to start and make its answers up. A setup with `CLASSIFIER=model` is unchanged. **If your settings file came from the old example, it says `CLASSIFIER=stub`, so change it to `model`.** A server that starts with the stub now says once that its answers are made up. `.env.example` leaves the setting empty.
  - #327: the API answers only to `localhost`, an IP address or a name in `API_HOSTS`. Behind a tunnel, or anywhere people reach it by a public name, set `API_HOSTS`, or their requests are refused with a 421 ([serve/README.md](../serve/README.md)).
  - #297: the live map moved to a new address on Dec 23, and the old one has since been deleted. A copy of the app that still names the old one can't load the map.
- **Privacy.**
  - #320: the server no longer keeps the web addresses of its latest city queries in memory. They held the exact location. The server fixes close the one rare gap that was left. They also keep single words of a note, an address or Claude's answer from staying in memory once the report is done (#328).
  - #303: without the boundary file, no Los Angeles or San Diego point goes to San Francisco's data service (#222).
- **Other websites.** #303 and #327: a web page on another site can't read the API's answers or ask it for a report (#253, #324). The server fixes: the API refuses any request that a browser says came from another website, with a 403 on every path, so such a page can't make a visitor's browser run `/classify` either (#322). The app isn't affected: it sends neither of the two headers that the check reads, as the iPhone Simulator and the Android emulator have shown in Expo Go ([part 4](evidence/v2/ios-911-2026-12-24/README.md#part-4-the-request-headers-and-the-911-rows-again)). On an `http` address other than the computer's own, a page can still make it ask `/context` or `/jurisdiction`, without reading the answer ([SECURITY.md](../SECURITY.md#not-protected-yet)). A link on a web page to `/health` or `/docs` gets the 403 too. Typing the address works.
- **Limits.**
  - #275: one client can ask `/report` for 10 answers a minute by default, counted before the request is read.
  - #303: with `TRUST_CF_CONNECTING_IP=1`, that limit counts callers by Cloudflare's header, as the report budget already did (#276). Each endpoint keeps its own store of callers.
- **`/context`.** #294: it also says whether reports are on for that place (`report_writer_on`). Against an older server, the app offers no report outside San Francisco.
- **Claude's settings and answers.**
  - #252: if the check of a San Francisco report for web addresses and phone numbers fails, `/report` answers 503 (`ReportFilterFailed`). An emergency gets the fixed words instead.
  - #291: `REPORT_EFFORT` sets Claude's effort. With a value it doesn't know, `/report` answers 503 and `/health` says `report_ready: false`. An answer that stopped early is refused, even if it reads like a whole report.
  - #300: the report is read from the last text block of Claude's answer, so an unfinished block before it no longer loses the report.
  - The server fixes: a malformed model name in Claude's answer gives the usual 503, not a 500 (#302).
- **The San Diego download.** #272: it doesn't read the body of a redirect. #298: it refuses a redirect whose port can't be read.
- **The API's documentation pages.** #303: they are off unless `API_DOCS=1` (#254).
- **Hosting.** #314: [HOSTING.md](HOSTING.md) says where the API could run and what has to change first. Nothing is hosted.
- **Dependencies.** #280 pins the Anthropic SDK and the Python packages CI installs to the versions the API runs on. #287 clears five medium Dependabot alerts in the app's packages. Newer alerts are in `docs/STATUS.md`, Known limitations, security.

### For contributors
- **The report writer for other cities.**
  - #264 changed its prompt and wrote down the rules for run 2 of its evaluation before the run.
  - #277 records the result, on Claude Opus 5.5: a pass under those rules, a fail under run 1's word check, and not final until a person has read the answers. Los Angeles and San Diego reports stay off.
- **San Francisco's report writer.** #295 registers its first evaluation, on Claude Opus 5.6. It ran on Dec 24, from 06:57 to 07:07 UTC. There's no final result yet.
- **Tests.**
  - #278 and #293: timing tests compare against the machine they run on.
  - #282 removes one Mac's home folder from paths in the repo, and adds a test that keeps it out.
  - #298: a city pack whose content changes needs a new version number.
  - #330 also fixes a privacy test from #320 that could fail at random.
  - #342 gives the tests that wait or measure time more room, so that a slow machine alone doesn't fail them. Some check an order, or count what a search reads, instead of timing it.
- **CI** runs on pull requests, and on `main` only when someone starts it by hand (`docs/DECISIONS.md`, 2026-12-23). [CONTRIBUTING](../CONTRIBUTING.md#merge-checklist-every-pr-before-merging) says what that asks of a merge.
- **Docs and evidence.**
  - #290 rebuilds the README, adds [ARCHITECTURE.md](ARCHITECTURE.md) and [SECURITY.md](../SECURITY.md), and checks every relative link in CI.
  - #286 re-records the README demo on v2.0.
  - #270 adds the evidence of the device pass that v2.0 was tagged on.
  - #284 carries out the decisions on getting the repo ready to be public.
  - #288 updates STATUS after Dhruv's own edit of `CLAUDE.md` (`65486d1`), which names the app Fixline and adds the two logging and proxy flags to the start command. #311 adds how to read Claude's answer.

## v2.0.2
v2.0.2 is v2.0.1 (`ddb6d0e`) with two more pull requests, both merged on December 28, 2026 (`git log --first-parent --merges --oneline ddb6d0e..eaac827`), and one commit on top that sets the version number and updates these pages. Dhruv said yes to it that day ([decision](DECISIONS.md#2026-12-28)). Everything under [Since v2.0](#since-v20) is in it too.

**#375, the rest of California** (#263), merged as `07cab6f`:
- **Outside San Francisco, Los Angeles and San Diego,** the app now names the problem and the city or county to tell, and gives the details to copy. It doesn't check for open reports there, writes no report and shows no phone number.
- **In 12 places** it links to a page for reporting problems ([which ones, and the rule for a link](DATA_SOURCES.md#where-to-file-destinations-not-data)).
- **In the three cities,** the app's outline of San Francisco is exact, where v2.0.1 has a box that takes in strips of neighboring cities (#319). Some blocks inside Los Angeles and San Diego that v2.0.1 turns away can go on (#243).
- **The Privacy Policy and the Terms** have new sentences for this, dated December 28, 2026.

**#377, a size limit for photos,** merged as `eaac827`. It closes a gap that v2.0.1 and earlier versions have: a small made-up picture could push the photo server's memory up by hundreds of MB ([STATUS](STATUS.md#known-limitations-security-below-the-review-bar)).

**For whoever runs the server:**
- **`/classify` refuses two more kinds of image,** from the header and before it decodes them (`MAX_IMAGE_PIXELS` and `MAX_ASPECT_RATIO` in `serve/classifier.py`):
  - more than 25 megapixels: a 413, `image has more than 25 megapixels`;
  - a long side more than 20 times the short side: a 400, `image's long side is more than 20 times its short side`.
- **The real model decodes one upload at a time.** `CLASSIFIER=stub` refuses the same images.
- **Camera photos aren't affected.** The app shrinks every photo to at most 1280 pixels on its long side first. A picture from the library that is more than 20 times as long as it is wide is refused. A script that sends camera files of more than 25 megapixels has to shrink them.
- **The boundary file is needed for every place outside San Francisco,** as it was for Los Angeles and San Diego. Without it, `/context` can't name a place outside the three cities, and there the app says "Couldn't find the city or county". Run `scripts/fetch_boundaries.sh` once ([serve/README.md](../serve/README.md)).
- **`/context` sends a link outside the three cities only for those 12 places,** and never a phone number or an app there (#313).
- **Update the server together with the app.** v2.0.1's server doesn't send which kinds of problem a place's page names, and the app needs that to show the button. So with an older server, places outside the three cities get no button to their page.

**What was checked:**
1. **Result on both phones, on December 28, 2026,** in Oakland, Fresno and San Francisco: right in the iPhone 17 Pro Simulator, from 12:02 to 12:19 UTC, and on an Android emulator, from 13:40 to 13:45 UTC. These were test copies that can't call anyone, and a stand-in answered for the server. [STATUS](STATUS.md#now-dec-23-2026), under "Now", says which commit was seen and what the stand-in made up.
2. **More places outside the three cities, on December 24, 2026,** at `09b86c4` and `c582355` (STATUS, V2 milestone, Merged). Some sentences of the Privacy Policy and the Terms, the row with the matches of a typed address and the late 911 alert have changed since `c582355`.
3. **The size limit:** by the tests in `serve/tests/test_image_pixels.py`. What the pictures did to the memory before, and what the largest allowed ones cost now, is in the [decision](DECISIONS.md#2026-12-28).

**What has to pass before the tag,** on the commit that gets it: `scripts/check_all.sh --no-cache`, and one CI run on `main`, started by hand (Pre-deploy, above).

**What wasn't checked:**
- **v2.0.2's own build** wasn't opened. The app's code that was seen differs from it only in the version number.
- **No real phone** has shown the screens for the rest of California.
- **The buttons to the 12 report pages** weren't pressed on December 28. Someone last read the pages on December 23, 2026. [DATA_SOURCES](DATA_SOURCES.md#where-to-file-destinations-not-data) asks for that before each release, and when this section was written it hadn't been repeated for v2.0.2.
- **Google's question about location accuracy,** on Android. The copy that was looked at skips it.
- **The checks of the 911 warnings** weren't run again. They are v2.0.1's (Since v2.0, above).

**What stays as in v2.0.1:**
- **From January 1, 2027, no check for existing reports in Los Angeles,** until the city publishes its 2027 dataset and Fixline has it. #240 isn't in v2.0.2.
- **A 911 warning can still be missed** (#317, #359), or be lost in a few rare faults on the server (#339). A second one can be lost if it arrives just as the first late alert is being closed (#379). On Android, a late 911 alert can, in rare cases, come up once more after it was answered (#317, #360). Nobody can tell from the alert whether it's new. If anyone is in danger, call 911. Only if you know that nobody is, press *Close* again. [STATUS](STATUS.md#known-limitations) has all of these. What #359 does in v2.0.2 stands there under [Now](STATUS.md#now-dec-23-2026), "New in v2.0.3", because v2.0.3 repairs it.

## v2.0.3
v2.0.3 is v2.0.2 with everything that merged after it, up to January 2, 2027 (`git log --first-parent --merges --oneline v2.0.2..v2.0.3`), and one change on top that sets the version number and updates these pages. Dhruv said yes to it that day ([decision](DECISIONS.md#2027-01-02)), and knew that two limits with 911 stay (below).

**911, the reason for this release.** Five repairs:
1. **A tap on a 911 button that went out late is repaired** (#393), apart from rare cases. In v2.0.2 and earlier, on an iPhone, a tap beside a finger that rests on the screen can wait and go out with the next tap somewhere else. Now a press on a 911 button counts only if it belongs to a touch in which a finger landed on that button. An old press can still go out if two fingers land in the same instant or, on an iPhone, if the page changes under a finger just as it lands ([decision](DECISIONS.md#2026-12-30)).
2. **A second late warning is no longer lost behind the first** (#379, #360), below.
3. **On the iPhone, a late warning is no longer lost if it lands just as you leave the app** (#359), below.
4. **A few rare faults on the server no longer cost a warning that Claude has given** (#339, [decision](DECISIONS.md#2026-12-27)).
5. **The link *In danger? Call 911* stands at the top of every view of Result** (#380, #384), below.

**The late 911 alert: a second warning is no longer lost behind the first** (#379, and with it #360). That's the phone's own alert, which comes when Claude flags a danger after you've left that report's page. The [rule](DECISIONS.md#2026-12-28) says what it does and why.
- **A second warning gets its own alert.** If it arrives while the alert for another report is up, its alert comes after you've answered the first. Warnings that are still waiting after an answer, or when you come back to the app, can share one alert. In v2.0.2 and v2.0.1 the second warning can be lost. The second alert has words of its own: "Another possible emergency" and "This is a new warning about something you sent. If anyone is in danger, call 911."
- **Somebody who wants to call is never held back, except once, in the first 2.1 seconds after an alert has shown them a warning for the first time while a keyboard was up.** The time is set when the alert shows the warning; a keyboard that goes away doesn't end it. That one press on *Call 911* only brings the alert back, as in v2.0.2, and the next one calls. A cursor in a field counts as a keyboard. What's new: it also goes for a warning that came while the app was away, if the cursor is still in a field when you come back.
- ***Close* waits 2.1 seconds more often,** so that a double tap can't close a warning you haven't read: on an alert that comes right after a press with a new warning, and on one that follows a call, also a call that couldn't start.
- **After *Call 911* nothing gets in the way of the call.** The next alert comes when you're back in the app, or once the app has stayed in front for 10 seconds. If the call couldn't start, one comes at once, as before.
- **A press on an alert that was left over doesn't bring up one more** on Android (#360).
- **On the iPhone, a warning that lands just as you leave the app is no longer lost** (#359). In v2.0.2 and v2.0.1 its alert can get no place on the screen then, and every later warning stays silent too, until the app is started again. Now the alert comes up when you return. If one was up already when you left, you find one more on each return and have to close each one. The [decision](DECISIONS.md#2026-12-30) says why.
- **What it costs:** you can see two alerts about the same thing, and the same warning can come up twice if you press *Call 911* on it within 2.1 seconds. The rest is in [STATUS](STATUS.md#known-limitations), with the rare cases that are left.
- **A warning can still be missed** as before, if Fixline is closed or in the background when Claude answers (#317), and if Claude's answer is broken in a way that the server can't tell from the text on a sign (#339).

**The link *In danger? Call 911* stands at the top right on every view of Result** (#380, #384):
- **What was wrong:** v2.0.1 and v2.0.2 don't have it while a photo is being identified, after that failed, or on the list of categories. On the finished result it was at the very end. In v2.0.2, if the result was short, that was exactly where *Cancel* or *Use this category* had been a moment before, so a finger could land on it and open the phone's call screen. For v2.0.1 that wasn't worked out.
- **What is new:** it stands in the bar at the top, opposite the back arrow, and doesn't scroll. It's there beside the red *Call 911* card too. "Step 2 of 2" and the time are now the first line of the page. With large text on a phone held upright, the bar shows only the arrow and the link. On the iPhone, the page of Report starts 4 points lower.
- **What can still happen** ([STATUS](STATUS.md#known-limitations)): the link can come up under your finger if you turn the phone just as you press a button on Result. It can also on a small, old Android phone with the largest text, if *Identify* is tapped twice quickly while the keyboard is open.
- **A distance no longer breaks before its "m"** at large text, as in "within 75 m" (#380).
- **Seen** on December 29 and 30, 2026, on two simulated iPhones (17 Pro and SE 3) and an Android emulator in two sizes, in a test copy that can't call anyone ([decision](DECISIONS.md#2026-12-28)). No real phone has shown it.

**Los Angeles in January** (#240): the city starts a new dataset each year, and the one for 2027 isn't out yet. Until Fixline can read it, the check looks in the 2026 records through January 30 and says that newer reports may be missing. From January 31 it asks nothing and says that it's incomplete. It never says that there are none. In v2.0.2 and earlier the check is off from January 1 ([STATUS](STATUS.md#now-dec-23-2026), One date).

**The live map's demo reports stay** (#343). By the 90-day limit they would have gone around January 22, 2027. Real reports still go after 90 days. It works once the map's functions are deployed from this change, for every version of the app. That has to come before January 22, or the limit takes them first. The app no longer says how old a demo report is, and the Privacy Policy, dated January 2, 2027, says that they stay.

**Small things in the app** (#242, #261, #329, #345, #388, and parts of #334 and #366): what they are and which were seen is in [STATUS](STATUS.md#now-dec-23-2026), under "New in v2.0.3".

**For whoever runs the server:**
- **Update the server together with the app.** The change for Los Angeles and the one for #339 are on the server.
- **`/map/save` takes a report only from a place where `/report` would write one** (#354). Anywhere else it answers 422.
- **An upload that stops arriving gets a 408** after 60 seconds, and its connection is closed (#371, in part). One that keeps moving is never cut.
- **The 413 for an upload over 11 MB goes out at once,** and the server reads the rest before it closes the connection (#326).
- **`/classify` answers 400 to a location that isn't on the map** (#370).
- **San Diego's file in `serve/cache/` gets smaller at the first start** (#386). Only the eight columns Fixline uses stay. A whole copy from an earlier version is cut down or removed.
- **A report title over 80 characters ends with "…"** (#349).
- **Six scripts that ask public sites send nothing without `--run`** (#299), and `scripts/check_all.sh` fails when an installed Python package differs from the 58 exact versions in `serve/pinned/requirements.txt`, where `serve/constraints.txt` was before (#281).
- **The pack for the rest of California is 1.2.0** (#313): ten phone numbers without a source are gone. No answer carried them.

**Packages** (#331): 51 security alerts are fixed, all in packages that other packages bring along. None was in the app on a phone.

**What was checked:**
1. **The tests,** with each pull request and on the last content of this release.
2. **Los Angeles in January:** on January 1, 2027, at 08:07 UTC, just after midnight there, every test file about Los Angeles passed on `main` at `cf6490c`, 4,898 tests for the server and 939 for the app. They use stand-ins for the city. Nobody has asked the city's real records in January.
3. **One finger on a 911 button still presses every time:** 41 of 41 presses on both simulated phones on December 30, 2026, with harmless buttons that use the same code (#393).
4. **The late alert in pictures,** on both simulated phones on December 30, 2026, in a test copy that can't call anyone. Nobody pressed a button in them:
   - the title "Another possible emergency" on Android, 360 dp wide, at 200 % text. It takes two lines, and "emergency" isn't cut off. All of the text and both buttons are in sight;
   - two alerts with different words at the iPhone's largest text size (#359), on an iPhone 17 Pro and an SE 3. The hidden one doesn't stick out, and the front one's title and both buttons are whole. The end of its text is out of sight, with one alert as with two ([STATUS](STATUS.md#known-limitations)).
5. **The late alert in a model of both phones,** besides the app's tests ([decision](DECISIONS.md#2026-12-30)). On the iPhone Simulator, on a plain page and not in our app, an alert asked for while the app was being left didn't appear, 3 of 3 times, and two alerts stood whole one behind the other, 2 of 2 times.
6. **The late alert, answered** ([what was seen](evidence/v2/late-alert-2027-01-02/README.md)), on January 2, 2027, 09:32 to 09:44 UTC, with the app's code of `767daf4`, in a test copy that can't call anyone. One round each, and only *Close* was pressed on an alert:
   - **two alerts, one after the other,** in the iPhone 17 Pro Simulator and on an Android emulator: the second warning came while the first alert was up, and its own alert came at once after *Close* on the first. A later *Close* ended it, and no alert was left;
   - **an early *Close* on the second alert,** on Android: 431 ms after the first *Close* it didn't count, and the alert came back with the same words;
   - **a warning that is still owed comes back,** on Android (#360): the app's own "Replace the photo" took the alert's place, and the warning was back at once. "Replace the photo" is gone then, so *Retake* has to be pressed again.
7. **The 12 report pages** outside the three cities, on January 2, 2027, each opened once: 11 still name what Fixline says they take. Hayward's didn't load ([DATA_SOURCES](DATA_SOURCES.md#where-to-file-destinations-not-data)).

**What has to pass before the tag,** on the commit that gets it: `scripts/check_all.sh --no-cache`, and one CI run on `main`, started by hand (Pre-deploy, above).

**What wasn't checked:**
- **No real phone has shown v2.0.3,** and its own build wasn't opened.
- **An early *Close* on the second late alert, on an iPhone.** Our own rule for tests near a 911 button allows one touch at a time there, and that takes longer than the 2.1 seconds. The tests and the model show it, and the emulator did (above).
- **How long a phone takes to open a call.** Never press a 911 button to test it.

**What stays as in v2.0.2:**
- **A tap beside a resting finger can be lost,** *Call 911* included (#361). Lift all your fingers and tap again.
- **A late 911 alert can come up in front of a call that is just starting** from the red card or the link (#383). If anyone is in danger and the call hasn't started, press *Call 911* on the alert. In v2.0.3 the link stands in more places, so this can happen in more places too. v2.1 repairs it ([decision](DECISIONS.md#2027-01-02)).
- **A 911 warning can still be missed** if Fixline is closed or in the background when Claude answers (#317), and in rare cases while it's open. [STATUS](STATUS.md#known-limitations) has all of these.
- **On the live map,** a place's own pin is usually hidden behind its card (#336), and on the iPhone, pins and rings stand 8 to 11 points to the right of and below their place (#367). If you turn the phone while a card is open and close it there, the pin can be cut off or off the map (#390).
