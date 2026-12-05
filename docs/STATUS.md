# Snap311 status

Milestone: M4 Test run, done on Dec 2 2026, with its outputs committed in #51 (M1 Stabilize: #1 to #3 on Oct 29, the self-test fix #4 on Nov 1 2026). The ViT-L experiment ended on Nov 30 with neither probe past its gate, so ens2 is the final model and the Nov 2 freeze holds (`docs/DECISIONS.md`, 2026-11-30). Dhruv ran the three ledgered test commands (`reports/TEST_LEDGER.md`) on Dec 2. Dhruv chose path B, with the Claude baseline, on Nov 3 (`docs/TEST_RUN.md`).

## Done (with evidence)
- New private repo `dhruvsood12/snap311` with all 15 branches, full history and the `val-logits` release (21 assets). Old repo `dhruvsood12/CalHacks` untouched.
- Merged to `main` on Oct 29, each followed by a green CI run on `main`:
  - #2 one-owner rules (`210f1f5`)
  - #3 Claude guardrails (`b4e268c`)
  - #1 all nine hackathon branches with history (`88f3edd`). `git log main` has 18 commits by Nirvaan and 13 by Krishang.
- On `main` (`88f3edd`), locally:
  - `verify_data.py`: 0 failures
  - `guard_repo.py`: checked 211 tracked files, 0 failures
  - `pytest eval/tests`: 28 passed. `pytest serve/tests`: 12 passed.
  - mobile and convex `npx tsc --noEmit`: exit 0, after `npm ci`
- Guard self-test: `.claude/hooks/selftest.sh` gives "149 passed, 0 failed" on `main` (`5a91d9d`), including a block that runs the merge guard's live CI check against a stub `gh`.
- Real model on MPS: `/health` reports `ens2-siglip2-dinov2-s13`, `/classify` returns 200, `/context` returns live DataSF data. See `docs/AUDIT_2026-10-29.md` item 4.
- Weights in `artifacts/ens2-siglip2-dinov2-s13/` (gitignored). The member sha256 match the release.
- Parity of the served artifact (`eval/parity.py`, 340 pre-registered val images; tolerances fixed in the script before the first run, unchanged since). Served config, MPS float32 (`reports/parity_ens2-siglip2-dinov2-s13.json`): **FAIL on 1 of 4 checks**. The max ensemble probability difference is 0.02003 against a tolerance of 0.02. The other three pass:
  - member logits: max 0.19 and 0.13
  - ensemble top-1 agreement: 1.0
  - abstain agreement: 1.0

  The worst image already abstains in both. Latency 145.5 ms per image (median of 10), load 2.85 s, 1.83 GB MPS memory.
- Parity investigation (`eval/run_parity_diagnostics.sh`, `eval/pixel_probe.py`). Ruled out:
  - MPS: MPS against CPU float32 passes every check, with max difference 1e-5 (`reports/parity_..._vs-cpu-fp32.json`). CPU float32 against the release fails the same way (0.02004, `reports/parity_..._cpu.json`).
  - Pillow and JPEG decoding: Pillow 9.3 to 13.0 give identical model input pixels on all 340 images (`reports/pixel_probe.json`).
  - Ensemble combination: served path, calibration and spec all average member probabilities (code read).
  - Checkpoint: logits and weights come from the same `best.pt`.

  bf16 accounts for part of the gap: under bf16 on CPU, mean logit differences fall about 27-44% and images over 0.01 fall from 22 to 5 (`reports/parity_..._cpu_bf16.json`). No local bf16 reproduces training's CUDA kernels, though: the max rises to 0.0226 and one abstain decision flips. The rest is training hardware, which wasn't recorded (`ml/train.py` records versions from now on). Float32 stays the served precision: it is the only configuration with zero decision changes. **Accepted by Dhruv on Nov 1 2026, with the deviation documented** (`docs/DECISIONS.md`).
- API fixes (#6, `f685ff5`): a refusal that carries text is now `ReportRefused`; `/classify` runs off the event loop with a model lock; only an unreadable image is a 400 (classifier failures are 500); the `/report` rate limit trusts `cf-connecting-ip` only with `TRUST_CF_CONNECTING_IP=1`. Each fix has a test that failed first, and `serve/tests/test_model_classifier.py` runs the real model locally.
- Geo-prior beta sweep on val (`reports/geoprior_sweep_ens2-siglip2-dinov2-s13.json`, `eval/calibrate.py` on a copy of the artifact; the served `model_meta.json` is unchanged).
  - `calibrate.py` picks beta 0.5 by val macro-F1, but the paired cluster-bootstrap difference from beta 0 (`reports/geoprior_delta_ens2-siglip2-dinov2-s13.json`) is macro-F1 +0.0005 [-0.0047, +0.0064], top-3 -0.0054 [-0.0097, -0.0014], AURC +0.0009 [-0.0035, +0.0045].
  - beta 0.25 is flat on every metric, and beta 0.75 and above are worse on every metric.
  - So location gives no measurable gain on val. **Dhruv kept beta 0 on Nov 1 2026** (`docs/DECISIONS.md`); the served artifact is unchanged. `PLAN.md` was corrected in #11.
- Final model, paired against ens2 on val (`reports/ensemble_delta_ens2-siglip2-dinov2-s13.json`).
  - The greedy three-member and four-member ensembles don't improve macro-F1 measurably. The greedy three-member improves top-3 (+0.0087 [+0.0041, +0.0132]) but answers confidently less often (66.1% against 67.2% at the 0.90 rule).
  - Neither is servable from the release. **Dhruv kept ens2 on Nov 2 2026.**
- Flip test-time augmentation on all 4,252 val images (`reports/tta_delta_ens2-siglip2-dinov2-s13.json`): no metric moves measurably, and flip doubles inference. **Dhruv left it off on Nov 2 2026.**
  - The same run extends parity to all of val: local logits differ from the released ones by at most 0.39 and 0.22 per member (means 0.016 and 0.011), with top-1 agreement of 99.65% and 99.74%.

- Merged on Nov 2 2026, each after the full local suite, an independent review and green CI, then re-verified on `main`:
  - #10 Claude merges its own PRs (`5a91d9d`). Three review rounds found and closed guard holes. The Bash guard now allows one `dhruvsood12/snap311` merge per command, with a literal head SHA and live green CI.
  - #11 docs pass (`2f41e29`): the model card, `PLAN.md`, README, DEMO and `serve/README.md` match what was decided and measured. An independent agent fact-checked every changed line against the file it cites.
  - #13 STATUS and the sealed-row record (`abc0ad8`).
  - #12 app end to end (`82145a4`, the app session's): the app runs in the iOS Simulator against the real model, live DataSF context and the Convex map. It fixes two result-screen dead ends: when the report writer is down, it offers copy-details and the sf311.org link, and when none of the top 3 fits, it lists all 17 categories. Evidence is in the PR. Not tested: a physical phone, Android, the camera, and a real Claude report (no key).
  - #14 `nearby_checked` on `/context` (`df5e934`): an unchecked open-reports lookup (failure, timeout or a DataSF error object) is no longer an empty "none nearby". The app's wording for it ships with the design PR.
- Merged on Nov 2 and 3 2026, through the same checklist:
  - #15 `scripts/check_all.sh` (`4c468ed`) runs the local suite in parallel and is now step 1 of the merge checklist. #20 (`9859a69`) allows it without a prompt.
  - #16 a 15 s timeout on photo preparation (`5478816`).
  - #17 the Fixline design reskin (`2137e75`), including the app's wording for an unchecked open-reports lookup.
  - #19 `city_open_nearby` left out when the lookup was unchecked (`6aeeb04`). The Convex schema and functions are deployed to the dev deployment, and the live `clusters` query returns 5 places and 7 reports.
  - #21 the app is named Fixline in user-facing copy (`660d747`). The repo, project and API stay Snap311 (CLAUDE.md).
  - #22 `check_all.sh` runs on a detached `main` and reruns `npm ci` on a stale install (`ea5ac64`).
  - #24 the `/context` timeout test no longer depends on wall-clock time (`500353f`).
  - #23 area clusters on the map (`86f58a0`) and #26 "+1 this report" (`3a7a785`). The +1 was deployed to Convex and checked once in the simulator.
  - #25 faster CI (`5ee62fb`).
  - #27 a write limit for the whole deployment: 20 `reports:save` and 60 `reports:confirm` per minute (`2ba168e`). Tested with `convex-test` in CI and `check_all.sh`, and deployed. #28 is the app's wording when it hits (`6cd0cf2`).
  - #29 the pre-registered ViT-L experiment and its cost-capped RunPod runner (`0b3858d`).
- Merged on Nov 3 to 27 2026 (PT), through the same checklist:
  - #30 STATUS through #29 and the test hold (`6b6a3c7`). #31 DECISIONS wording: an unpulled pod is stopped, not deleted (`3bd9301`). #33 the pod's self-removal uses runpodctl v3 commands (`5ae9a48`).
  - #32 `/report` request bounds (`057321b`). It checks the request against its contract and caps the image at 7,000,000 base64 characters, all the other fields together at 8,000 characters of JSON and the body at 11 MiB. It rejects a latitude or longitude that is not a finite number in range, and a `chosen_label` outside the 17 categories. It limits reports to 5 per IP per 10 minutes, 30 per hour and 100 per day (`REPORT_LIMIT_*`, read on each request). An error names the field at fault but never echoes its value, and never passes on the upstream reply. Each check has a test that failed first.
  - #34 path B's val dev run (`1961d02`, `reports/claude_zeroshot_dev.json`).
  - #35 stage 1 of the ViT-L experiment runs on this Mac, not RunPod (`954b15d`, `docs/DECISIONS.md` 2026-11-27).
  - #37 Android location fallback (`ec95d52`) and #36 Android photo preparation (`bb00631`), the design session's. Both bugs were found on the Android 16 emulator (Pixel 7, Expo Go 58.0.5), and each fix was checked there before and after:
    - Declining Google's "Location Accuracy" dialog left the location unresolved. On Android only, the app now waits up to 10 s for a GPS fix without the dialog, then uses a last fix under 2 minutes old.
    - Every Identify failed at "Photo prepared", because expo-router decodes route params twice and Expo Go's cache folder is literally named `%40anonymous%2F…`. The app now retries the load once with `%` escaped.
    - The camera path was checked later, on Nov 30 on `ceb8438` (see below).
  - #38 the push guard checks only the `git push` part of a command (`9c88d07`). The guard self-test now has 181 cases.
  - #40 the photo reaches the result screen in memory (`mobile/src/handoff.ts`), with only a token in the route (`6f2c965`, the design session's). Before it, the result screen's thumbnails got the same double-decoded URI on Android Expo Go. The fix was checked A/B on the Android emulator with the same photo: the category header's thumbnail went from an empty square to the photo. The Identifying row's thumbnail was not captured. Rule from now on: never route a file URI, or anything that can contain `%`, through expo-router params.
  - #41 and #42 `scripts/check_all.sh` caches a PASS for an identical tree and environment, and always runs both `tsc` checks (`ceb8438`). A run that skipped the real-model tests is never reused, and `--no-cache` forces a fresh run.
- Merged on Nov 30 2026: #43, the ViT-L stage 1 outcome (`3ae2c07`, the run's session). Neither ViT-L probe clears its gate (`reports/probe_vitl_gate.json`):
  - SigLIP-L val macro-F1 0.73492 against 0.73566; DINOv2-L 0.70243 against 0.71503.
  - So ens2 is the final model, the Nov 2 freeze holds, nothing is fine-tuned and no GPU was rented (`docs/DECISIONS.md`, 2026-11-30).
  - The test's frozen-probe baseline stays the ViT-B `siglip2-square` probe, Dhruv's choice on Nov 30. `PLAN.md`, the model card and `docs/TEST_RUN.md` now name it instead of "best frozen probe".
- App checks on `ceb8438` (Nov 30, the design session's), after #36, #37 and #40:
  - iOS Simulator (iPhone 17 Pro), gallery photo: the real model returned "Damaged or missing traffic sign" at 0.92, routed to SFMTA, and the category header shows the photo.
  - Android emulator, camera path with the virtual scene: location resolved after declining the accuracy prompt, the photo was prepared and classified (abstain, then the picker), and the header thumbnail shows the camera photo.
- `/report` end to end with the real key, twice, one call each time, with Dhruv's OK. First on Nov 27 2026. A temporary instance on port 8010 loaded the key; the shared API on 8000 never does. The request was one val `sidewalk_defect` photo, classified by the real model at 0.80. It returned 200 in 18.8 s, valid against `contracts/report.response.schema.json`, with no key material in the response and live DataSF address and fix-time context. The 18.8 s was measured while the ViT-L features were extracting on the same machine. The second call, on Nov 30 2026 after the ViT-L run ended, re-timed it: the same photo returned 200 in **8.7 s**, contract-valid, with no key material in the response. Each time, the temporary instance was stopped and its config removed.
- On `main` (`0b3858d`), locally, with `scripts/check_all.sh`: verify_data 0 failures, guard 0 failures, self-test 149 passed, `.venv` pytest 68 passed with the real-model tests. The API on 127.0.0.1:8000 still runs `df5e934`'s serve code; since then only `serve/tests` and two new backbone entries in `ml/data.py` changed, neither of which affects the served model.
- M4 prep: `docs/TEST_RUN.md` has the exact commands for both paths. `.venv` (Python 3.12, torch 2.15.0, timm 1.0.30) is built in the main checkout. The val-only pre-flight passes (`reports/test_preflight.json`): `final_eval.py`'s parity check gives a max of 2.0e-7 against a limit of 1e-4, and the frozen probe agrees with its released val logits on top-1 for 99.4%.

- The one test run, Dec 2 2026 (PT). Dhruv ran the three ledgered commands, path B. The ledger rows were merged in #44 (`18aaa35`), and `git_sha` in every output is `18aaa35`.
  - Claude zero-shot ran first on the 20-id cost check, then on all 1,020 pre-registered ids. Every request ended with `end_turn`, none went unanswered, and the batch cost $2.32 (`reports/claude_baseline.json`: `n`, `n_no_answer`, `stop_reasons`, `cost_usd_batch`).
  - `eval/final_eval.py` ran on all 4,372 test images. Its val parity check gave a maximum difference of 1.7e-7 (`reports/final_eval.json: parity_check`).
    - Headline `without_geo_prior` (β = 0): top-1 0.780 [0.763, 0.793], macro-F1 0.778 [0.761, 0.788].
    - 1,020-image subset, top-1: model 0.798, Claude zero-shot 0.710, cascade 0.784, `siglip2-square` probe 0.728 (`reports/final_eval.json`: `without_geo_prior`, `subset_1020`).
    - `post_hoc` is false in `final_eval.json`, `claude_baseline.json` and `claude_baseline_first20.json`.
  - The outputs were committed byte for byte in #51 (`3f282ab`), per `docs/TEST_RUN.md` §5.
    - The six files were checked with `shasum -c` against the run's `SHA256SUMS`, in the branch and again after the pull into the main checkout.
    - The originals were moved, not deleted, to the gitignored `artifacts/final-eval-2026-12-02/originals/`.
  - The model card's §4.1 and §4.2 are filled from `reports/final_eval.json`. At the val threshold, test selective accuracy is 0.895 with a lower-95% bound of 0.885. The threshold was set on val to keep that bound at 0.90 or above (`without_geo_prior.selective`).
- Also merged on Dec 2 2026 (PT), through the checklist:
  - #45 About reads the test numbers from `reports/final_eval.json` (`80d1c89`, the design session's).
  - #46 the whole identify request reaches the result screen in memory (`01e0738`, the app session's).
  - #47 model card §5 lists the measured val confusions (`07b6078`).
  - #48 physical-phone runbook (`03baf45`).
  - #49 `/report` authenticates with `ANTHROPIC_API_KEY` only (`7aebf3e`).
    - Before it, the SDK could also pick up `ANTHROPIC_AUTH_TOKEN`, a profile or federation settings. So a server whose `/health` said `report_ready: false` could still spend.
    - Without the key, `/report` now answers 503 before it builds a client.
    - The API on 127.0.0.1:8000 was restarted on this code. `/health` reports `report_ready: false`, and a valid `/report` answered 503 in 0.04 s.
  - #52 the About screen shows the test numbers (`3250157`, the design session's). `mobile/src/accuracy.json` was generated by `npm run accuracy` and matches `reports/final_eval.json` field for field. The design session reports that the Simulator shows the same figures.
  - #53 the model card's test numbers and STATUS through #51 (`87fa7d6`).
  - #54 STATUS records #52 and #53 (`cb165fb`).
- Merged on Dec 2 and 3 2026 (PT), through the finish plan's quality bar (one merge at a time, each SHA sent to the coordinator session):
  - #55 body text scales to 200% without clipping, WCAG 1.4.4 (`47b8e95`). The tab bar, title bars, brand bar and button labels, including "Call 911", stop at 150% (`CHROME_FONT_SCALE`; Known accessibility gaps). #56 text input borders meet 3:1 contrast, WCAG 1.4.11 (`74f4003`). Both are the design session's.
  - #50 the identify handoff tests (`8366619`, the app session's).
  - #57 the user docs match the app, with the README accuracy taken from `reports/final_eval.json` (`d868a26`, the coordinator's). The README and `mobile/README.md` now say that Android EXIF GPS is untested.
  - #60 screen readers announce status changes, WCAG 4.1.3 (`cf180c8`, the design session's). Classification, the report result, the 911 card, add-to-map, +1, the photo, the location and address matches are announced. `cd mobile && npm test` passed 28 of 28, and the iOS Simulator showed no layout change at the default size or AX5 (`docs/evidence/a11y/60-announcements/`).
  - #63 flags a GPS or photo fix outside San Francisco (`eacd79e`, the app session's). The screen shows "OUTSIDE SAN FRANCISCO", the address entry opens empty, and Identify waits. The check is in `mobile/src/place.ts`: the south edge is the county line at 37.708, the Marin Headlands are excluded, and typed addresses get the same check. Tests were written first and failed without the fix. Emulator before and after: `docs/evidence/android/outside-sf/`.
  - #64 the README and `mobile/README.md` describe the out-of-SF flag (`d823014`, the coordinator's).
  - #62 section titles are headings for screen readers, WCAG 1.3.1 (`ac50dda`, the design session's). "Identifying..." is a polite live region instead. A source test was written first and failed; `cd mobile && npm test` then passed 42 of 42. Screenshots at the default size and AX5: `docs/evidence/a11y/headings/`.
  - #61 the release docs (`862f34a`, the lead session's): `docs/RELEASE.md`, the security review evidence, and STATUS and DECISIONS through #64. check_all passed at its head, an independent fact-check approved after one fix, and CI was green.
  - #65 touch targets are at least 48, WCAG 2.5.8 (`50db239`, the design session's). This covers text links, secondary buttons, address rows, the cluster card's close handle, the Retake button and map pins. Source tests were written first and failed; `cd mobile && npm test` then passed 49 of 49. Before, after and AX5 screenshots: `docs/evidence/a11y/touch-targets/`.
  - #66 controls and images have a correct name, role and state, WCAG 4.1.2 (`5aea37d`, the design session's). It changes accessibility props only, with no visible change. Tests were written first and each failed before its change; `cd mobile && npm test` then passed 63 of 63. iOS Simulator screenshots: `docs/evidence/a11y/roles-labels/`.
  - Whole-code security review of `serve/` and `convex/`, by the `/security-review` method. It found nothing at confidence 8 or more (`docs/evidence/security-review-2026-12-03.md`). It raised two observations below that bar, and both are fixed:
    - #58 decodes uploads only as JPEG, PNG or WebP, so an EPS upload can't reach Ghostscript (`2b6a9c7`). Tests were written first: 3 failed without the fix. Live check: an EPS upload to `/classify` gets 400.
    - #59 makes `reports:save` refuse NaN and Infinity (`55fd097`). Tests were written first: 6 failed without the fix. The functions were pushed to the dev deployment, and `npx convex function-spec` lists the same 4 public and 2 internal functions as `convex/functions/*.ts`.
  - Left as they are, by design, for the demo deployment (`docs/DECISIONS.md`, 2026-12-03):
    - the Convex write limits are global per mutation;
    - `confirm` lets one caller add many +1s;
    - `city_open_nearby` has no upper bound. The #59 review rated this 4 of 10 as an exploit, so it's below the bar.
  - On Dec 3, the shared API on 127.0.0.1:8000 ran main `d868a26`, keyless, from `/Users/dhruvsood/snap311`. It has the same `serve/` code as `ac50dda`.
    - `/health`: `ok`, `ens2-siglip2-dinov2-s13`, `report_ready: false`.
    - `/classify`: 200 for a JPEG (0.16 s warm), 400 for an EPS.
    - `/context`: 200, and 400 for an unknown label.
    - A keyless `/report`: 503.
  - `docs/RELEASE.md` is the release checklist, with evidence per line.
  - The Android pass (app session), on main `74f4003`.
    - Setup: emulator `fixline_pixel` (Pixel 7, Android 16, Expo Go 58.0.5), the shared keyless API and the dev Convex deployment.
    - Passed:
      - the language picker: 6 languages, and picking Español relabels the report row;
      - Identify: under a second. A low-confidence photo offers three choices, then routes with live context;
      - Back while classifying: the photo, GPS fix and language are kept;
      - the keyless report path: the "couldn't write the report" card, with Copy details and sf311.org;
      - Copy details: 127 characters (category, owning team, address and coordinates);
      - Open sf311.org: a VIEW intent that opens Chrome;
      - the map: 7 reports at 5 places, with the legend and a pin card.
      - Nothing was written to Convex.
    - A restart of the shared API cut one `/classify` mid-flight. The app kept its state, and Retry worked.
    - Reproduced: an out-of-SF GPS fix isn't flagged. A Mendocino fix showed "Photo and location ready". Fixed in #63 (`eacd79e`).
    - Not reproduced: the camera needing a second tap after the first permission grant. Four attempts on `74f4003` all opened on the first tap:
      - "While using the app";
      - "Only this time";
      - after clearing the camera app;
      - with "Don't keep activities" on.
      It was seen once, under heavy host load. No fix shipped. Dhruv watches for it on the phone run.
    - Found later, library-photo GPS (main `50db239`): Android's system photo picker strips a photo's GPS, even with `ACCESS_MEDIA_LOCATION` granted, so library photos use the phone's location. A Dolores Park EXIF photo picked with the phone in Mendocino showed "Your phone is outside San Francisco". #68 now says so on screen (see Known limitations).

- Merged on Dec 4 2026 (PT), through the same quality bar:
  - #67 map pins and area rings are named buttons, and focus moves to the cluster card when it opens and back to the map heading when it closes, WCAG 4.1.2 and 2.4.3 (`5fc4a05`, the design session's). Tests were written first; `cd mobile && npm test` then passed 72 of 72. Map screenshots at the default size and AX5: `docs/evidence/a11y/map-markers/`. Not tested:
    - whether TalkBack can reach the pins on Android (react-native-maps keeps the label only in a view tag there);
    - either focus move, at runtime;
    - the open card, because simulated touches didn't select a pin in the Simulator.
    The TalkBack pass below checked the first two on Android. The focus moves work, but the pins are unlabelled.
  - #68 says on screen when a picked photo's location couldn't be read (`d625bff`, the app session's).
    - In SF, a note reads "This photo's location couldn't be read, so Fixline used your phone's. If you took the photo somewhere else, change the location." Screen readers hear the same sentence.
    - Outside SF, the warning starts "This photo's location couldn't be read, and your phone is outside San Francisco."
    - Tests were written first and failed. `cd mobile && npm test` then passed 76 of 76, and check_all passed at `8fe4d36`.
    - Emulator before and after: `docs/evidence/android/library-gps/`.
  - #70 the README and `mobile/README.md` say that Android library photos use the phone's location (`fb114ce`, the coordinator's).
  - #71 on Android, the note and street address fields take their names from their visible labels, and the "Something else" option no longer has an empty segment, WCAG 1.3.1, 3.3.2 and 4.1.2 (`0f0d292`, the design session's).
    - Tests were written first and failed. `cd mobile && npm test` then passed 84 of 84, and check_all passed at `a6c4ae8`.
    - TalkBack now reads the note field as "… Edit box for NOTE · OPTIONAL", and "Something else" as "Something else, See all 17 categories. Button" (`docs/evidence/a11y/field-labels/`).
    - Not tested: VoiceOver. iOS keeps its existing `accessibilityLabel`.
  - #72 the Map tab has a List/Map toggle with a list of places, and Android pins are named, for the TalkBack blocker, WCAG 4.1.2 (`1920045`, the design session's).
    - Each list row is a button named like its pin and opens the same card. The map is hidden from screen readers while the list shows, and the switch is announced.
    - On Android, pins and area rings get a `title` and an empty callout, so TalkBack names them and Google Maps draws no info bubble. iOS is unchanged.
    - Pin and row names end with the agency in words, for example "Graffiti, 1 report, near 500 Castro St, Public Works". The legend now says "1 report".
    - Tests were written first and failed. `cd mobile && npm test` then passed 85 of 85, and check_all passed at `582b3fd`.
    - TalkBack read the pins and rows by name, and focus moved to the card and back (#72's description). Screenshots on Android and on the iOS Simulator at the default size and AX5: `docs/evidence/a11y/map-list/`.
    - Not tested: VoiceOver. Known gaps: at AX5, a card for a place with several reports is taller than the screen, so its title and Close are off-screen (fixed by #74). Closing a card returns focus to the map heading, not to the row that opened it.
  - #73 the "No location yet" note no longer says a photo "has no GPS data" when it can't know that (`0ca2c8f`, the app session's).
    - It names the photo only when a chosen library photo was tried: "This photo's location couldn't be read, and location access is off." For a camera photo, or "Use my location instead", it says "Location access is off." or "Your phone couldn't find its location."
    - Screen-reader announcements are unchanged.
    - Tests were written first and failed. `cd mobile && npm test` then passed 95 of 95, and check_all passed at `9c63baf`.
    - Emulator before and after, with location denied: `docs/evidence/android/no-location/`.
  - #75 `DEMO.md` quotes #73's new no-location wording (`57ac520`, the coordinator's, docs only).
  - #74 the map's place card fits the screen at AX5, with a visible Close, and secondary button borders reach 3:1, WCAG 1.4.4, 2.1.1 and 1.4.11 (`3915153`, the design session's, items B1, S1 and S2 of its review).
    - The card is capped at 60% of the map screen. A fixed header holds the counts, a 48x48 "Close" button and the agency title, and the rest scrolls. Android Back closes an open card, only while the Map tab is focused.
    - Secondary button borders go from 1.52:1 to 5.06:1, and a test fails below 3:1.
    - Tests were written first and failed. `cd mobile && npm test` then passed 98 of 98, and check_all passed at `347b791`.
    - iOS Simulator at the default size and AX5, and Android with TalkBack and Back: `docs/evidence/a11y/card-ax5/`.
    - Not tested: VoiceOver, and landscape (the app is portrait-locked). Known gaps: at AX5, the card's label column breaks "LOCATION" across two lines, and `closeCard` in `map.tsx` isn't memoised, so the card re-subscribes to Back on each map render (harmless; left for the final gate).
  - #76 when Claude flags a possible emergency, the result screen scrolls the 911 card into view and screen reader focus moves to its title, "This looks dangerous. Call 911.", WCAG 2.4.3 and 1.4.10 (`7e6fe1b`, the design session's, item S6).
    - The urgent announcement stays. The scroll offset is clamped to the scrollable range and runs only for emergencies.
    - Tests were written first and failed. `cd mobile && npm test` then passed 104 of 104, and check_all passed at `cdbdb24`.
    - It was exercised with the app's mock API, patched locally to return an emergency (the patch isn't in the PR): iOS Simulator at the default size and AX5, and TalkBack focus on Android (`docs/evidence/a11y/emergency-focus/`).
    - Not tested: VoiceOver, and a real Claude emergency report. The focus move may cut the urgent announcement short (Known accessibility gaps).
- The design session's final report and its fresh WCAG 2.1 AA review of main at `7e6fe1b` (Dec 4, `docs/evidence/a11y/design-final-2026-12-04/`). Every accessibility PR it lists is merged (#55, #60, #62, #65, #66, #67, #71, #72, #74, #76). #77, opened after it, is a draft for Dhruv. The review found one AA failure, the portrait lock (S5, Dhruv's decision in Next), and one Level A failure, the "Done" link's name (fixed by #80). The rest is under Known accessibility gaps.
- #79 pins `fastapi==0.162.0` and `starlette==1.10.0` and holds `opentelemetry-api>=1.45.2,<1.46` in `serve/requirements.txt` (`0b6afd3`, the lead's). CI's guards job had gone red on every PR: 33 serve tests failed once CI installed opentelemetry-api 1.46.0 (for example run 47397546254). The mechanism and the rule for lifting the pins are in `docs/DECISIONS.md`, 2026-12-04.
  - Reproduced first in throwaway venvs: 33 failed with opentelemetry-api 1.46.0 on fastapi 0.165.1 and on 0.162.0, and 42 passed with 1.45.2 on both. So pinning fastapi alone wouldn't have fixed it.
  - A fresh install of the new requirements passed 42 serve tests (1 skipped) and 50 eval tests. check_all passed at `68c9843`, an independent review and a scoped re-review approved it (`pip-audit` found no known vulnerabilities), and CI was green.
  - The shared API on 127.0.0.1:8000 was restarted on `0b6afd3`, keyless. `/health` shows `ens2-siglip2-dinov2-s13` with `report_ready: false`. `/classify` answered 200 in 1.03 s, an EPS upload 400, `/context` 200 in 0.79 s, and a valid `/report` 503 in 0.03 s.
- #80 the language list's "Done" link is named "Done, close the language list", so a voice command like "Tap Done" works, WCAG 2.5.3 Level A (`6b11504`, the app session's, a final-gate fix). The design session's review found it.
  - A parser-based guard in `mobile/scripts/a11y.test.mjs` checks the capture screen: every link or button there that overrides its name must start with its visible label. It failed before the fix, and the reviewer's mutations were rerun against it.
  - `cd mobile && npm test` passed 105 of 105, and check_all passed at `68a2f51`. An independent `/code-review high` and a re-review approved it.
  - Not tested: iOS Voice Control and Android Voice Access saying "Tap Done".
- #81 a location found for an older photo never replaces a newer one (`02c93a7`, the app session's, final-gate finding a). Before it, Retake while a location was still being found could let the older run finish last and overwrite the new photo's location, its note and its announcement, so the report went to the wrong place.
  - Each `locate()` run takes an id and drops its result if a newer run has started, the pattern the address entry already uses.
  - A parser-based guard in `mobile/scripts/place.test.mjs` failed on main and passes now, and the reviewer's mutants were rerun against it. `cd mobile && npm test` passed 105 of 105, and check_all passed at `6e2f8e4`. An independent `/code-review high` approved it.
  - On `fixline_pixel`, three back-to-back runs with the GPS moved between them each applied their own location. The overlap itself couldn't be reproduced on the emulator, so the guard test is the evidence for the race.
- #78 Result's loading and error states scroll, so Retry, Back to the photo and Cancel are reachable at AX5 (WCAG 1.4.4), and the address results' names start with their visible text (WCAG 2.5.3, Level A, found by the final gate) (`760c9a8`, the design session's).
  - Each state is its own keyed scroller, so one doesn't open at another's scroll offset. The found row is now named "‹address› · San Francisco. Use this address", and the not-found row "‹query› · not found in SF, send as text".
  - Guard tests fail on each regression the PR lists. `cd mobile && npm test` passed 109 of 109, and check_all passed at `29116c7` and `15e430d`. An independent review and a re-review found no blockers.
  - iOS Simulator before and after, at AX5 in portrait and in landscape: `docs/evidence/a11y/result-scroll/`.
  - Not tested: Android, and the address names read aloud (the unit tests pin the exact strings).
- #82 raises the floor to `python-multipart>=0.0.31` in `serve/requirements.txt` (`afb12e2`, the lead's). The final gate's delta review flagged CVE-2024-53981 below 0.0.18. OSV lists seven later advisories fixed in 0.0.22 to 0.0.31, and none for 0.0.31 or newer, so the floor is 0.0.31. The `.venv` has 0.0.33, so nothing running was exposed.
  - With a 0.0.30 constraint the requirements don't resolve. A fresh install passed 42 serve tests (1 skipped) and 50 eval tests, check_all passed at `f6e6746`, an independent review approved it (it reran the OSV queries and the tests at 0.0.31), and CI was green.
  - The shared API on 127.0.0.1:8000 was restarted on `afb12e2`, keyless. `/health` shows `ens2-siglip2-dinov2-s13` with `report_ready: false`. `/classify` answered 200 in 1.01 s, an EPS upload 400, `/context` 200 in 3.73 s, and a valid `/report` 503 in 0.05 s.
- #83 the Report screen's language Change/Done toggle is a button that reports whether the list is expanded, WCAG 4.1.2 (`8b2cad2`, the design session's, item S2 of the gate review). Before it, the toggle was announced as a link with no state.
  - Guard tests pin the role and the state, and the reviewer's own mutations failed them. `cd mobile && npm test` passed 111 of 111, check_all passed at `8962166`, and an independent review approved it.
  - iOS Simulator at the default size and AX5, open and closed: `docs/evidence/a11y/language-toggle/`.
  - Not tested: Android, VoiceOver and Accessibility Inspector. React Native's mapping is quoted in the PR.
- #84 Result's category picker and report each keep their own scroll position, and the "Show the English copy for the city" toggle is a button that reports whether it is expanded, WCAG 4.1.2 (`084872d`, the design session's, item S1 of the gate review, with the toggle in `980f011`).
  - `cd mobile && npm test` passed 113 of 113, and check_all passed at `362ed55`. Both of its commits had an independent review.
  - iOS Simulator screenshots: `docs/evidence/a11y/picker-scroll/`.
  - Not tested: Android and VoiceOver.
  - The reviews' notes, not fixed because the queue was frozen after #84: the English copy guard pins the toggle but not the block it shows, so inverting that condition would still pass; and the report card has no key, which is safe today because the report always returns to null before a new one arrives.
- The design session's combined TalkBack pass, at main `5fc4a05` (`docs/evidence/a11y/talkback-2026-12-04/`).
  - Setup: `fixline_pixel`, Android API 36, TalkBack 16.0. The spoken text is TalkBack's own text-to-speech strings, read from its VERBOSE log; no audio was recorded. Real TalkBack gestures were used.
  - Passed:
    - #60's announcements: "Photo added.", "Location found." and "Damaged sidewalk, 87 percent confident. Routed to SF Public Works."
    - #62's headings on the Report, Result, picker, Map and About screens.
    - #66's roles and labels: radio buttons with their checked state, the disabled Identify button, the confidence progress bar, and the +1 button.
    - #67's focus moves: onto the card title when a pin opens it, and back to "San Francisco, Heading" when it closes.
  - Blocker, WCAG 4.1.2 on Android: TalkBack reaches all 5 map pins but reads each as "Unlabelled". react-native-maps keeps the label only in a view tag there, and Expo Go can't take a native patch. The fix is a list alternative to the map, which also gives +1 a path off the map. Fixed by #72.
  - Moderate: the note field's only name is its placeholder. Fixed by #71.
  - Low:
    - the legend says "1 reports" (fixed by #72);
    - "Something else" has an empty segment in its label (fixed by #71);
    - the progress bar reads its value first;
    - some About text is split into extra stops.
  - Not exercised:
    - the 911 card;
    - add-to-map and the failed +1, which would write to the live map;
    - address matches, which are announced on iOS only;
    - abstain;
    - VoiceOver.
- #85 the live map's copy of a report clips `title_en` and `address` to the 200 characters `reports:save` accepts, without splitting a character (`10190de`, the app session's, final-gate finding 7). Before it, a typed address over 200 characters that still geocoded in San Francisco made Add to map fail every time, Retry included. The full address still goes into the report and the copied details.
  - `mobile/src/mapText.ts` adds `clipForMap` and `MAP_TEXT_LIMIT = 200`. A test that parses `mapDraft` was written first and failed on `main`; `cd mobile && npm test` then passed 115 of 115, and check_all passed at `8c3204b`.
  - Not checked in the app, because that would write a test report to the live map.
  - Its review's notes on the parser-based guard: it checks only `mapDraft`'s first `return`, it matches spreads by their text, and any function named `clipForMap` satisfies it. A shorthand field fails it with a `TypeError` rather than a clear message.
- #86 the Map's place list reaches the tab bar instead of leaving a strip of live map under it, the hidden map takes no touches in list mode, and a place card says a GPS fix is "Phone's location when the report was made" rather than "Phone's GPS when the photo was taken" (`2835dc3`, the design session's, final-gate findings 3 and 6). The old wording was wrong for a chosen photo whose GPS couldn't be read (#68).
  - Each change has a guard test in `mobile/scripts/a11y.test.mjs` or `place.test.mjs` that failed on `main` before the fix. `cd mobile && npm test` passed 118 of 118, and check_all passed at `cf36e63`.
  - iOS Simulator screenshots, read only against the live map: `docs/evidence/map-list/`.
  - Not checked: Android (the tab bar pads the same inset there) and VoiceOver (no names, roles or order change).
  - In list mode with a card open, a tap in a gap no longer closes the card through the map; the card's Close button still does.
- #88 a keyless `/report` is always 503 and never touches the rate limit, the serve tests can't load a developer's key, and the upload error names WebP (`89219e8`, the lead's, final-gate findings 2, 8 and 15). Before it, a keyless server answered 503 five times and then 429, and the keyless calls used up the hourly and daily budgets a key would later need.
  - `serve/app.py` checks for a key after validating the body and before the limiter. `serve/tests/conftest.py` points `SNAP311_ENV` at a missing file and drops `ANTHROPIC_API_KEY` before any test imports the app, when pytest is given `serve/tests` as CI and check_all do.
  - Each test was written first and failed: the 6th keyless call got 429, and the key guard failed with a scratch key file. pytest passed 97, and check_all passed at `479b988`.
  - An independent review with a security pass found nothing at confidence 8 or more; its two nits are fixed in `d88818d`.
  - The API was restarted on `89219e8`: nine keyless `/report` calls in a row all returned 503.
- #87 `reports:save` caps every string argument and accepts only the 17 categories in `contracts/categories.json` (`b6e8db6`, the lead's, final-gate finding 4). Before it, only `title_en` and `address` were capped, so about 17 saves of about 1 MiB each could break the live map's query.
  - Caps: `title_en` and `address` 200 (unchanged, the same count as #85's `clipForMap`), `display_name` and `agency` 80, `language` 35, `model_label` and `submitted_label` 32, `model_version` 128. Each is well above the longest value the app sends today.
  - Tests written first: 18 failed before the fix. `cd convex && npm test` then passed 41 of 41, including all 17 categories with their real names and agencies, a 107-character default ensemble name, and the at-cap case in non-ASCII text. check_all passed at `1c4db34`.
  - An independent review with a security pass found nothing at confidence 8 or more. Its one low finding, a `model_version` cap of 64 that a default ensemble export would exceed, is fixed in `0ff42fb`. Left as nits: `model_label`, `submitted_label`, `display_name` and `agency` are length-capped free text, not checked against the contract.
  - Pushed to the dev deployment from a clean checkout of `main` at `b6e8db6`, with `npx convex dev --once`, on 2026-12-04 at 20:35 UTC ("Convex functions ready!"). The same refused call (an unknown category and a 201-character `title_en`) got "text field is too long" before the push and "unknown category" after it, so the new code is live; it wrote nothing, and `listRecent` shows no such row. `npx convex function-spec` lists the same six functions. The demo seed writes rows directly, and all its values fit the caps, so it was not rerun.
- Merged on Dec 4 2026 (PT), after the design session's review of `d028c46` (`docs/evidence/a11y/review-d028c46/report.md`):
  - #89 the tab bar's role reaches VoiceOver on iOS, WCAG 4.1.2 (`8c41e58`). Before it, React Native 0.88 mapped the `tab` and `tablist` roles to no iOS trait, so VoiceOver read a tab as "Selected, Report", with no role.
    - On iOS the bar is now a `tabbar` and each tab a `button`, and the current tab keeps `selected`. Android keeps `tab` inside a `tablist`. The visible tab bar doesn't change.
    - A source guard in `mobile/scripts/a11y.test.mjs` fails on main, and each of 7 mutations fails it. `cd mobile && npm test` passed 119 of 119, check_all passed at `f460784`, CI passed 3 of 3, and an independent review approved it with nits.
    - iOS Simulator at the default size and AX5: `docs/evidence/a11y/tab-role/`.
    - Not checked: VoiceOver's speech, including whether it adds "tab, 1 of 3"; Accessibility Inspector's traits, which need a macOS permission prompt that Dhruv would have to answer; and TalkBack, since Android's roles don't change.
  - #90 a selected button shows a check mark, not only a colour, WCAG 1.4.1 (`b3b5dd3`). Before it, `SecondaryButton` showed its selected state by colour alone. Against the unselected state, its text was 1.36:1, its border 2.15:1 and its fill 1.07:1. It is used by Same issue and Different, the report language chips, Copied, the place card's +1 once done, and "On the map · See it".
    - A selected button shows the `check` icon in place of its own, and at AX5 its label wraps beside the mark (`flexShrink: 1`).
    - A source guard fails on main, and each of 5 mutations fails it. `cd mobile && npm test` passed 120 of 120, check_all passed at `66e7070`, CI passed 3 of 3, and an independent review approved it with nits.
    - iOS Simulator, the duplicate choice before and after at the default size, and after at AX5: `docs/evidence/a11y/selected-mark/`.
    - Not checked: the language chips, Copied, +1 done and "On the map" on screen (the same component change), Android, VoiceOver and TalkBack (the name and state don't change).
  - #91 the duplicate check's result and its failure are announced, WCAG 4.1.3 (`c7857a2`). Before it, a screen reader user heard nothing when Result found open reports nearby or couldn't check.
    - The result reads, for example, "1 open report within 75 m. Say whether yours is the same issue." or "No open reports within 75 m." A failure reads "Duplicate check failed. Retry the check, or tick the box to file without it." Both go through the existing queued `announce()`, and the tick box never announces.
    - Tests were written first: against `d028c46`'s source, the three new tests failed. All 8 mutations are caught. `cd mobile && npm test` passed 123 of 123, check_all passed at `0b37b1d`, CI passed 3 of 3, and an independent review approved it with nits.
    - iOS Simulator at the default size and AX5, with the location at 2121 Mission St: `docs/evidence/a11y/duplicate-announce/`.
    - Not checked: VoiceOver's speech; the failure path on screen, because mock mode always returns a context, so only the tests cover it; and TalkBack. React Native 0.88 ignores `queue: true` on Android, so the duplicate check may cut off the classification (Known accessibility gaps; `docs/PHONE_RUN.md`, §4 step 13).
  - #92 the translated report and the language chips are tagged with their language, so VoiceOver can read them in that language's voice, WCAG 3.1.2 (`4184a62`). Before it, VoiceOver read a 中文 or Русский report, and the chips, with the device's voice.
    - The report's title, description and next steps, and the 911 card's body, carry `report.language`, and each chip carries its own tag. The tags are the app's existing ones in `mobile/src/languages.ts`: `en`, `es`, `zh-Hans`, `fil`, `vi` and `ru`. The English copy and the app's own text stay untagged.
    - Two source guards fail against `d028c46`'s source, and each of 9 mutations fails exactly one test. `cd mobile && npm test` passed 125 of 125, check_all passed at `172ea7f`, CI passed 3 of 3, and an independent review approved it with nits.
    - iOS Simulator at the default size and AX5, of the chips and a Spanish mock report: `docs/evidence/a11y/language-of-parts/`. The tag isn't visible, so these show only that the tagged views render as before.
    - Not checked: the voice VoiceOver uses, which needs an iPhone; and Android, where `accessibilityLanguage` has no effect in React Native 0.88. Language names inside English text, such as "Report in 中文", stay untagged (Known accessibility gaps; `docs/DECISIONS.md`, 2026-12-04).
- The design session's fresh WCAG 2.1 AA review of main at `d028c46` (Dec 4, `docs/evidence/a11y/review-d028c46/report.md`, the reviewer's report copied byte for byte). A fresh subagent ran `design:accessibility-review` and read the `mobile/` source, with 33 iOS Simulator screenshots at the default size and AX5 (it opened 21). The screenshots aren't committed.
  - It counts 5 AA blockers. #89 to #92 fixed four of them, admitted by the coordinator as freeze exceptions (#89's and #90's descriptions). The fifth is the 1.5x cap on button, tab, title bar and brand bar text (1.4.4, S4), which is Dhruv's call (Next).
  - It also finds that the portrait lock fails 1.3.4 (S5). Dhruv decided to unlock it, and #77 fixed it (below).
  - Its should-fix items and nits are under Known accessibility gaps, with line numbers moved to `988869b`.
  - It couldn't verify, without a device: whether announcements survive the view swaps; whether the focus moves for the 911 card and the place card land; the map pins' labels under VoiceOver; the Android live region in the address entry; and the 911, error, translated-report and language-picker states, which have no screenshots.
- #77 the app follows the device orientation, WCAG 1.3.4 (`988869b`). Dhruv decided to unlock it: asked "Should Fixline stop being locked to portrait (WCAG 1.3.4, PR #77)?", he answered "Yes, unlock it" (#77's description). The portrait lock had come in with the first app commit (`cb8e836`).
  - `mobile/app.json` sets `"orientation": "default"`, and the Stack's `contentStyle` pads each screen by the left and right safe-area insets (`mobile/src/app/_layout.tsx`), so in landscape nothing runs under the Dynamic Island. The first version padded the whole stack, which would have stopped the iOS 18 edge swipe back in landscape; the review caught it, and `6669d0c` moved the padding inside each screen.
  - Guards in `mobile/scripts/a11y.test.mjs` fail on the portrait lock, a Stack `orientation` option, an Info.plist orientation list, a root `SafeAreaView` around the stack, and a missing left padding. Each of the 5 mutations in #77's description fails exactly one test. `cd mobile && npm test` passed 127 of 127, check_all passed at `bd8e21f`, CI passed 3 of 3, and a review and a scoped re-review approved it with nits.
  - iOS Simulator, iPhone 17 Pro, mock mode: all four screens in landscape at the default size and AX5, and portrait again at the final head: `docs/evidence/a11y/orientation/`.
  - Not checked: Android in landscape, the camera and the system photo picker in landscape, the iOS 18 edge swipe on a device (the Simulator has iOS 26 only), and pin taps, which didn't register on the Simulator in either orientation (List mode works). These are in `docs/PHONE_RUN.md`, §4 step 15. Review nits left: the guards miss the iPhone-only `UISupportedInterfaceOrientations~iphone` key and an `orientation` option set inside a screen file, and pin grouping uses the window width, not the map's (`mobile/src/app/(tabs)/map.tsx:215`).
- The design session's final WCAG 2.1 AA review of main at `988869b`, after #89 to #92 and #77 (Dec 4, `docs/evidence/a11y/review-final-988869b/report.md`, the reviewer's report copied byte for byte). A fresh agent ran `design:accessibility-review` on the code in a detached worktree and opened 22 committed screenshots, which the report lists.
  - It verifies #89, #90, #91 and #77 as fixed, and #92 as fixed on iOS for the report text, the 911 card's body and the chips. Every text and UI colour pair passes contrast; the lowest is grey `#8D867B` on `#1E1C19` at 4.72:1.
  - It counts 3 AA blockers, each already waiting on a decision (Known accessibility gaps): the 1.5x cap on button, tab, title bar and brand bar text (1.4.4, S4, Dhruv's call); language names in their own script inside English text (3.1.2, admitted by the coordinator session, with the design session's fix PR in progress); and Android, where nothing carries a language tag (3.1.2, needs a dev build, Known limitations).
  - Its should-fix items and nits are under Known accessibility gaps.
  - It couldn't verify, without a device: VoiceOver's speech (whether tabs get "tab, 1 of 3", which voice reads the `zh-Hans` and `fil` tags, whether queued announcements survive the view swaps, and whether the 911 focus move cuts off "Possible emergency"); where VoiceOver and TalkBack focus lands in each focus-loss case; whether VoiceOver reads the react-native-maps pins on iOS; TalkBack's order, since Android ignores `queue: true`; the iOS 18 edge swipe back in landscape; Android in landscape and at its largest font size, and the Android live region in the address entry; focus visibility for a keyboard, Switch Access and iOS Full Keyboard Access (2.4.7); the voice VoiceOver uses for the English UI when the device language isn't English (3.1.1); and Voice Control names. The phone run covers all of these except the Android live region, focus visibility, the English voice on a non-English device and Voice Control names (`docs/PHONE_RUN.md`, §4 steps 13 to 15).

## In progress (other sessions, per the finish plan)
- Nothing. The final gate's fixes are merged: #85, #86, #88 and #87, in that order. The findings left open are under "Final gate findings left open".

## Known limitations
- Android doesn't meet WCAG 3.1.2 (Language of Parts). React Native 0.88 implements `accessibilityLanguage` on iOS only, and nothing in `mobile/src` uses `LocaleSpan` or a native prop instead. So TalkBack users who pick es, zh, fil, vi or ru hear the translated report, the app's main output, in the device's voice with no language information (`mobile/src/app/result.tsx:269` to `271`, `mobile/src/components/ResultParts.tsx:310`, `mobile/src/app/(tabs)/index.tsx:326`). The fix needs a dev build, which Expo Go can't run: a small native Text that applies a `LocaleSpan`, or a patch adding Android support for `accessibilityLanguage`. The final accessibility review of `988869b` counts it as one of its 3 AA blockers and suggests recording Android as not meeting 3.1.2 until then (`docs/evidence/a11y/review-final-988869b/report.md`, blocker 3).
- Android library photos use the phone's location, not the photo's own GPS. The app session found this on `fixline_pixel` (Expo Go 58.0.5, main `50db239`). A JPEG with GPS EXIF at Dolores Park, picked from the library while the emulator's GPS was in Mendocino, got "Your phone is outside San Francisco", even with `ACCESS_MEDIA_LOCATION` granted (`docs/evidence/android/library-gps/`). The cause is Android's system photo picker (expo-image-picker uses `PickVisualMedia`), which strips location. Reading the original needs a native `MediaStore.setRequireOriginal` call, and Expo Go can't make it. #68 (`d625bff`) says so on screen, and #70 (`fb114ce`) says so in the README. The phone run checks whether a real phone's picker behaves the same (`docs/PHONE_RUN.md`, §4 step 4).

## Known accessibility gaps
From the design session's final report, its fresh WCAG 2.1 AA review of main at `7e6fe1b` (both in `docs/evidence/a11y/design-final-2026-12-04/`), the accessibility PRs' own "Not tested" sections, the reviews recorded in #89 to #92's descriptions, the design session's review of main at `d028c46` (`docs/evidence/a11y/review-d028c46/report.md`, cited below as "the `d028c46` review"), and its final review of main at `988869b` (`docs/evidence/a11y/review-final-988869b/report.md`, cited below as "the final review"). The `d028c46` review cites lines at `d028c46`; the lines below are on `988869b`.
- Text size (S4, kept, an AA blocker): button labels (including "Call 911"), the brand bar, the title bars and the tab labels stop growing at 1.5x (`CHROME_FONT_SCALE` in `mobile/src/components/Text.tsx:4`). All other text stops at 2x, which meets WCAG 1.4.4's 200%. The largest iOS size, AX5, is about 3.1x. The `d028c46` review counts the cap as one of its 5 AA blockers (1.4.4): 13 pt button and tab text stops at 19.5 pt. It suggested raising the cap to 2 and adding `accessibilityShowsLargeContentViewer` on the tabs, and called it a judgement call if iOS Zoom is treated as enough.
  - The final review counts it as blocker 1 and doesn't treat it as a judgement call: 13 pt labels reach 19.5 pt where 200% needs 26 pt, and "Call 911" reaches 24 pt where it needs 32 pt, with no Large Content Viewer. The SC exempts only captions and images of text, and WCAG counts iOS Zoom, a screen magnifier, as assistive technology, so Zoom can't be how it is met. Its evidence is `docs/evidence/a11y/orientation/28-landscape-result-ax5.jpg`, `38-landscape-result-report-ax5.jpg` and `language-of-parts/04-language-chips-ax5.jpg`.
  - Its smallest fix is to set the constant to 2 and re-shoot AX5 in portrait and landscape. Labels already wrap, and the tab bar's minimum height grows. The language chips would then break worse, so they would need two columns at large font scales.
  - It stays Dhruv's call (Next).
- Orientation (1.3.4) is fixed by #77, and the final review verifies it. Left in landscape (#77's description and the final review):
  - At AX5 the Map's fixed summary takes about half the height. With a place card open, the card's scrolling body shows about two lines and covers the summary's last line, and in list mode the list has zero height (`mobile/src/app/(tabs)/map.tsx:352` to `353`). Everything still works by scrolling, and List mode does everything the pins do. The final review's fix is to let the summary collapse while a card is open (`docs/evidence/a11y/orientation/31-landscape-map-list-ax5.jpg`, `32-landscape-map-card-ax5.jpg`).
  - Cosmetic: the Map is no longer edge to edge in landscape, and pins overlap slightly more because pin grouping uses the window width.
- VoiceOver hasn't been checked on any device. With a real emergency report, the focus move to the 911 card's title (#76) may cut the urgent announcement short, so "Possible emergency" may not be heard; "Call 911." should be.
- Language of parts (3.1.2), from #92's review and the final review:
  - Admitted, PR in progress; an AA blocker in the final review (blocker 2): language names written in their own script inside English text are read by the English voice. `languageName()` returns the native label (`mobile/src/languages.ts:12` to `14`), and it is used in "Report in 中文" on Report (`mobile/src/app/(tabs)/index.tsx:308`), "Your report · 中文" on Result (`mobile/src/app/result.tsx:268`), Result's two hints (`result.tsx:761` and `772`), the announcement "Your report is ready, in 中文." (`result.tsx:403`) and "report in 中文" on the Map card (`mobile/src/components/ClusterCard.tsx:218`). These are nested or inline strings, so a tag can't cover only the name. #92's review rated it medium; the final review cites WCAG technique H58, whose example is this case, a language name written in its own language. Its smallest fix is an English name in each `LANGUAGES` entry, returned from `languageName()`, with the chips keeping their tagged native labels (`index.tsx:323`). VoiceOver's Detect Languages setting might switch the voice for 中文 and Русский, though not for "Tiếng Việt"; that wasn't checked. The coordinator session first held the fix for the phone run, then admitted it after the final review, and the design session is making it: English names from `languageName()` for English text, hints and the announcement, with the chips staying native and tagged (`docs/DECISIONS.md`, 2026-12-04).
  - Low: React Native builds a chip's state words, such as "radio button, unchecked", in the app language, and `accessibilityLanguage` applies to the label, value and hint. So a Русский chip may read those English words with a Russian voice. Not heard.
  - Android has no language tag at all (the final review's blocker 3; Known limitations).
  - Low: adding `accessible` to FaultCard's outer View would group the 911 card and drop its body's tag, and the guards would still pass.
  - Nit (the final review): mock mode tags its English mock text with the chosen language.
- Tab bar (4.1.2), from #89: whether VoiceOver adds "tab, 1 of 3" to each tab isn't verified; either way each tab now reads as a button with its selected state. The bar keeps its TabBar trait only because its background and border stop Fabric from flattening it; `collapsable={false}` would make that explicit (#89's review, nit).
- Selected mark (1.4.1), from #90's review, nit: at AX5 the 15 pt check looks small beside the 1.5x label (`docs/evidence/a11y/selected-mark/03-duplicate-choice-after-ax5.jpg`); it could scale or use stroke width 2.
- Focus (2.4.3). In the first six items below, the focused control goes away and nothing takes focus; the last two are about where focus returns and reading order. The `d028c46` review suggests sending focus to the new heading or control with `sendAccessibilityEvent`, and asks for a VoiceOver check. The final review lists the same cases, calls the first two likely failures that can't be proven without a device, and suggests moving focus to the new heading or the first new option, as #76 does.
  - choosing a report language collapses the chip list and focus resets (`mobile/src/app/(tabs)/index.tsx:327` to `330`);
  - "Something else" removes itself when tapped and opens the other categories, so screen reader focus has nowhere to go (moving focus to the first new category would fix it), and the list isn't a radio group (`mobile/src/app/result.tsx:669` to `679`). "Use this category" closes the picker the same way (`result.tsx:509` to `517`; the `d028c46` review);
  - opening or closing the category picker swaps the view without moving focus. So does each swap of Result's keyed ScrollView, from loading to the picker to the report (`result.tsx:578`, `598`, `627` and `775`; the `d028c46` review);
  - "Write my report" disappears when the report arrives, replaced by "Copy report" (`result.tsx:888` to `929`); the announcement covers it;
  - a successful Add to map replaces its button, so focus is lost; the "Added to the live map." announcement still speaks (`mobile/src/components/AddToMap.tsx:36` to `52`);
  - the location "Change" link removes itself when tapped, and the address entry goes away when an address resolves (`mobile/src/app/(tabs)/index.tsx:243` to `287`; the `d028c46` review);
  - closing a place card returns focus to the map heading, not to the list row or pin that opened it (#72; `mobile/src/app/(tabs)/map.tsx:233` to `244`), and ClusterCard has no `onAccessibilityEscape` (`mobile/src/components/ClusterCard.tsx:173`; the `d028c46` review);
  - on the Map, the pins come before the "San Francisco" heading and the List toggle in reading order.
- Announcements (4.1.3): the language list collapsing, "Something else" opening, "send as text", and the map finishing loading (`mobile/src/app/(tabs)/map.tsx:366` to `371`) are all silent. Both duplicate-check outcomes are announced since #91.
  - On Android, React Native 0.88 ignores `queue: true`. In mock mode the duplicate-check result arrives about 400 ms after the classification is announced, so if TalkBack lets the newer announcement interrupt, the category and agency could be lost. On iOS the two are queued. Not checked (#91's review, low to medium; `docs/PHONE_RUN.md`, §4 step 13).
  - The duplicate row's label always says "reports", so swiping to it reads "1 open reports" (`mobile/src/components/ResultParts.tsx:216`; #91's review and the `d028c46` review).
  - Wording (#91's review, nit): "No open reports of this kind within 75 m." would match the screen's "None open of this kind", and "Choose Same issue or Different." would name the buttons instead of "Say whether".
- Structure (1.3.1, 4.1.2): the brand bar's View isn't `accessible`, so on iOS its header role and label are ignored (`mobile/src/components/ui.tsx:217`; the `d028c46` review). The Result screen has no title heading, and the duplicate-check choices are two toggle buttons, not a radio group. The place card isn't modal, so pins behind it stay reachable.
- Roles (4.1.2, minor): `TextLink` defaults to the link role (`mobile/src/components/ui.tsx:183`), so these are announced as links but act as buttons: the "Duplicate check failed" card's "Retry check" (`mobile/src/components/ResultParts.tsx:307`), Result's "Change category" (`mobile/src/app/result.tsx:863`), the location "Change" (`mobile/src/app/(tabs)/index.tsx:255`), and the address entry's "Use my location instead" and "Cancel" (`mobile/src/components/AddressEntry.tsx:124` and `127`; the `d028c46` review). `TextLink` now takes `accessibilityRole="button"`, which would fix them all.
  - The place list's selected state is only in each row's label text, not in `accessibilityState`, and the list shows no visible selection (`mobile/src/components/PlaceList.tsx:34` to `39`; the `d028c46` review and the final review, nit).
  - "Something else" draws an empty radio circle but is a button (`mobile/src/components/ResultParts.tsx:269`; the final review, nit).
- Android TalkBack: a control with an expanded state gets Expand and Collapse in TalkBack's actions menu. Choosing one there changes the spoken state without opening or closing anything until the next tap; a double tap works. This is React Native's default, read from its code rather than seen on a device, and it applies to #83's language toggle and #84's English copy toggle; #84's description lists it under "Not checked". The fix would pass `accessibilityActions` and `onAccessibilityAction` through `TextLink`.
- Colour (1.4.1): a pin's agency is shown by colour only; the card and the list say it in words (`mobile/src/app/(tabs)/map.tsx:105`). The final review doesn't count it as a blocker for that reason, measures the pin hues at a similar lightness, 6.4 to 7.3:1 against the map ground, and suggests a letter on the pin. The note counter at its limit changes only colour, and extra typing is dropped silently (also 3.3.1). The 500-character limit isn't in the note field's label or hint either (`mobile/src/app/(tabs)/index.tsx:341` to `364`; the `d028c46` review).
- Errors (3.3.1): the Map has no failure state, so offline it shows "Connecting to the live map…" indefinitely.
- Reflow and layout: at AX5, the address entry's "Use my location instead" and "Cancel" touch because the row doesn't wrap, and on a 360 dp Android phone at 2x "Cancel" may overflow (1.4.10, an estimate). The "Русский" language chip breaks mid-word ("РУССК / ИЙ" at AX5, `mobile/src/app/(tabs)/index.tsx:413`), though it stays readable and tappable. At AX5 the selected "Español" chip breaks mid-word too ("ESPAÑO / L"), because the three-column chips are narrow for a label at 1.5x (#92, `docs/evidence/a11y/language-of-parts/04-language-chips-ax5.jpg`; this predates #92). The selected "Tiếng Việt" chip may wrap to two lines on a 375 pt phone at the default size, staying above 48 pt (#90's review, unverified). At AX5 the fixed label columns split words: the place card's "LOCATION" as "LOCATIO/N" (`mobile/src/components/ClusterCard.tsx:256`), and the evidence table's "CONFIDENCE" as "CONFIDEN/CE" (`mobile/src/components/ResultParts.tsx:381`, width 92). The evidence table's "…" mark is clipped to ".." (`ResultParts.tsx:384`). In the Map's list mode with a card open, the list has zero height and the map is fully covered. The `d028c46` review saw these in its AX5 screenshots, except the ".." (no screenshot cited), and suggests stacking the label above the value when the font scale is large. The final review lists them again, says the "…" mark is likely clipped (16 pt wide), and notes that 1.4.4 is met here because all the text is still shown.
- No visible focus style for keyboard or Switch Access users (2.4.7, not checked). Screen readers draw their own.
- Targets under 48 (the `d028c46` review): the title bar's Back button is about 22 dp tall and relies on a 12 dp touch margin, about 46 in all (`mobile/src/components/ui.tsx:244`); the acknowledgement checkbox is about 46; and the address input is 44 (`mobile/src/components/AddressEntry.tsx:136`). Each meets 2.5.8's 24 px, but is under the 48 that #65 set for the app.
- Android: after Report it too, Back on the Report tab leaves the app instead of returning to the Map. The final gate kept it as intended: it is React Navigation's default for the first tab and Android's bottom-navigation convention.
- Screen reader verbosity: the confidence bar reads its value before its label, About's "01" to "05" are read as digits, and some About text is split into extra stops. Nits from the `d028c46` review:
  - the confidence bar uses the progressbar role for a fixed value (`mobile/src/components/ResultParts.tsx:107`);
  - the pipeline step labels drop the time and the note (`ResultParts.tsx:80`);
  - the loading skeleton reads "Routed to" with nothing after it (`ResultParts.tsx:191`);
  - the title bar's elapsed clock updates every 100 ms (`ResultParts.tsx:33`). The final review says 2.2.2's loading exception applies, but 1 s would be enough.
- Scaling (the final review, nit): the 15 pt check mark (`mobile/src/components/ui.tsx:165`) and the fixed 20 pt pin badge (`mobile/src/app/(tabs)/map.tsx:415`) don't scale with text.
- Source guards from #89 to #92 (their reviews' nits). Each can miss a regression or fail on a harmless refactor:
  - #89: it still passes if someone adds `role="tab"` (the `role` prop overrides `accessibilityRole`), `aria-selected`, or `accessible` on the bar, and it fails wrongly if `accessibilityState` moves after `onPress`.
  - #90: it still passes with `size={0}` on the mark or with the mark moved into the loading branch, and it could slice the rendered row so that it fails if the mark leaves it. `mobile/scripts/a11y.test.mjs:740` has two statements on one line.
  - #91: it misses `announceUrgent(...)` or a variable on the tick box, and it breaks if the count is extracted, the announce moves before `setContextState`, or the call spans lines. The capped test uses `(10, true)`, though the server never returns more than 5, so `(5, true)` would be more realistic.
  - #92: it pins exactly six tags, so adding a seventh language fails it; it matches FaultCard's body line character for character; it needs `onPress` to be the Pressable's first prop; and it slices a 200-character window for the 911 card.
- Final gate findings 5, 9, 10 and 12 are accessibility issues too. They are listed under "Final gate findings left open".

## Final gate findings left open
The final gate (`/code-review max` and `/security-review` over `18aaa35..7e6fe1b`, run by the App session; its report is `docs/evidence/final-gate-2026-12-04/report.md`) reported these, and the coordinator recorded them here rather than fixing them before release. Each was checked against the code on `main` at `084872d`, and its line numbers were updated to `main` at `b6e8db6`.
- Finding 5 (lead and design): a map cluster's id is its newest member's id (`convex/functions/reports.ts:111`), and the open card is found by that id (`mobile/src/app/(tabs)/map.tsx:227`). So when a new report lands nearby, the id changes and an open card vanishes, with no announcement, and screen reader focus is dropped. It needs a design choice: a stable cluster id, or re-matching the open card to its new cluster.
- Nit 9 (design): pressing Search in the address entry doesn't cancel the 700 ms search delay (`mobile/src/components/AddressEntry.tsx:80`), so the lookup runs twice and the match is announced twice.
- Nit 10 (design): "Identifying…" is only a live region (`mobile/src/app/result.tsx:596`), and React Native's live regions work on Android only. So VoiceOver hears nothing when Retry starts identifying again. The #62 line above describes the live region but not that limit.
- Nit 11 (app): `mobile/scripts/accuracy.test.mjs:85` passes when `src/accuracy.json` is null even if `reports/final_eval.json` exists, and `npm run accuracy` would write null over the numbers if that file were missing. It is latent only: `src/accuracy.json` has values today.
- Nit 12 (design): `revealEmergency` (`mobile/src/app/result.tsx:333`) runs again on later layout changes, such as a text-size change or split screen, and scrolls the user back to the 911 card.
- Nit 14 (coordinator): `DEMO.md:8` cites "20,947 photos" from `reports/MODEL_CARD.md` and `data/SPLIT_MANIFEST.json` rather than from a `reports/*.json`, against `CLAUDE.md` rule 5. The number itself is right.
- From #86's re-review of `f52c351` (design), on the "hidden map takes no touches" guard in `mobile/scripts/a11y.test.mjs`: it still passes with the prop commented out inside the tag or with a later style that sets `pointerEvents: 'auto'`; it cuts the tag at the first `>`, so a later prop with an arrow function would fail it on correct code; and it takes the first `accessibilityElementsHidden={list}` without checking there is only one, though the `MapView` check would still catch a wrong match.
- From the final gate (nit): the secondary Copy button keeps its label as its accessible name while it shows "Copied" (`mobile/src/app/result.tsx:222`), so a screen reader that returns to it hears "Copy…". The "Copied" announcement still speaks. The final accessibility review lists it as a should-fix under 2.5.3, for the 2.5 s that "Copied" shows while the name stays "Copy details for the city".
- From #85's review (design): the map shows a clipped address with no mark that it was cut. A `maxLength` of 200 on the address field would be one option.
- From #85's review: Add to map offers Retry even after a refusal that can never succeed, such as a validation error, and says "Couldn't reach the live map." for every error except the rate limit (`mobile/src/components/AddToMap.tsx`). This predates #85.
- From #86's review (design): #86's guard for the place list's bottom edge checks only that `mobile/src/components/TabBar.tsx` contains the text `paddingBottom: insets.bottom`. It would still pass if the tab bar became `position: 'absolute'` or its padding became conditional, and the list would then end behind the home indicator.
- From #86's review (design): Result's "Phone GPS" (`mobile/src/app/result.tsx:72`) and the Report tab's "GPS" chip (`mobile/src/app/(tabs)/index.tsx:30`) overstate the phone's fix. `currentPosition` in `mobile/src/location.ts` asks for Balanced accuracy, which can come from Wi-Fi or cell towers, and on Android, if that fails, it can fall back to a last-known position up to 2 minutes old (`LAST_FIX_MAX_AGE_MS`). #86 changes the map card to "Phone's location when the report was made"; these two labels still say GPS.

## Known limitations, security (below the review bar)
- `serve/app.py`'s body-size guard checks only the `Content-Length` header, so a chunked upload skips it, and `/classify` reads the whole upload before its 10 MB check. That is a memory or disk denial-of-service risk only, the kind `/security-review` leaves out, and the API listens on 127.0.0.1. The code at `serve/app.py:146` confirms it. #88's review sent a 12 MB chunked JSON body to `/report` in a scratch run: the app parsed it and refused it with 400, using no rate-limit budget (#88's description).

## Next (needs Dhruv)
1. A physical-phone run (`docs/PHONE_RUN.md`, from #48). It now includes a screen-reader step (§4 step 13), a largest-text step (§4 step 14) and a landscape step (§4 step 15). TalkBack's speech was checked on the emulator, but VoiceOver hasn't been checked on any device, and Android hasn't been checked in landscape.
2. Decide whether the camera second-tap bug is closed. It was seen once, under heavy host load, and did not reproduce in 4 attempts on `fixline_pixel`, so there is no fix PR. Watch for it on the phone run.
3. Decide whether button labels, including "Call 911", should grow to 200% like body text (WCAG 1.4.4). They stop at 150% now, with the tab bar, title bars and brand bar (`CHROME_FONT_SCALE`; Known accessibility gaps, S4). The final accessibility review of `988869b` counts the cap as an AA blocker, and its smallest fix is to set the constant to 2 and re-shoot AX5.
4. Confirm that the key's Console workspace has a spend limit. It is the hard ceiling on Anthropic spend.
5. Approve one real Claude report in the app. It spends credit.
6. The user settings from the setup guide (B1). They change Claude Code's permission mode, so Claude doesn't apply them.
7. Decide whether dependencies get audited: turn on Dependabot alerts for `dhruvsood12/snap311` (a repo setting), or approve a `pip-audit` step in `.github/workflows/ci.yml`. Nothing audits them now. So the exact pins in `serve/requirements.txt` won't pick up a security fix on their own, and the `opentelemetry-api<1.46` ceiling could hold another package back if it later needs 1.46 (`docs/DECISIONS.md`, 2026-12-04; the final gate's delta review).
8. On the phone run, with VoiceOver on, choose 中文 and check whether "Report in 中文" reads 中文 in a Chinese voice, and the same for Tiếng Việt in a Vietnamese voice, with VoiceOver's Detect Languages setting on and then off (`docs/PHONE_RUN.md`, §4 step 13). The coordinator session held the 3.1.2 fix for language names inside English text until this is known (`docs/DECISIONS.md`, 2026-12-04; Known accessibility gaps).
9. Optional: `/code-review ultra` on the final `main`. It runs in the cloud and is billed, so only Dhruv can start it.

## Blocked
- Nothing.
