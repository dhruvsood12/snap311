# Snap311 status

Milestone: M4 Test run, on hold (M1 Stabilize: #1 to #3 on Oct 29, the self-test fix #4 on Nov 1 2026). The ens2 freeze is suspended while one pre-registered ViT-L experiment runs on val (`docs/DECISIONS.md`, 2026-11-03); nothing touches test until the final model is recorded. Dhruv chose path B, with the Claude baseline, on Nov 3 (`docs/TEST_RUN.md`).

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
- On `main` (`0b3858d`), locally, with `scripts/check_all.sh`: verify_data 0 failures, guard 0 failures, self-test 149 passed, `.venv` pytest 68 passed with the real-model tests. The API on 127.0.0.1:8000 still runs `df5e934`'s serve code; since then only `serve/tests` and two new backbone entries in `ml/data.py` changed, neither of which affects the served model.
- M4 prep: `docs/TEST_RUN.md` has the exact commands for both paths. `.venv` (Python 3.12, torch 2.15.0, timm 1.0.30) is built in the main checkout. The val-only pre-flight passes (`reports/test_preflight.json`): `final_eval.py`'s parity check gives a max of 2.0e-7 against a limit of 1e-4, and the frozen probe agrees with its released val logits on top-1 for 99.4%.

## Next
1. The ViT-L experiment on one RunPod GPU (`ml/pod/`, #29): stage 1 probe gate, then fine-tune only if a backbone passes, then the val-only adoption check against ens2 (`docs/DECISIONS.md`, 2026-11-03).
2. Path B val steps (Claude), which don't depend on the model: the 20-image cost check, then the 340-image dev run (`docs/TEST_RUN.md` §3).
3. Once the final model is recorded: the three ledger rows in one PR, then Dhruv's three test commands (`docs/TEST_RUN.md` §3.4 and §4).
4. Commit the outputs (`docs/TEST_RUN.md` §5), then fill the model card `TBD`s from `reports/final_eval.json`.

## Blocked
- `/report` end to end: needs the Anthropic key in the repo-root `.env`.
- Path B's paid steps: need a valid Anthropic key in the repo-root `.env`. Every val cost-check attempt so far stopped before any API call, and nothing was spent.
- The test run: on the ViT-L experiment's outcome.

## Waiting on Dhruv
- Put the Anthropic key in the repo-root `.env` (capped, non-default Console workspace), for path B and `/report`.
- Create the RunPod account and pod for the ViT-L experiment.
- Run the three test commands in `docs/TEST_RUN.md` §4, once the final model is recorded and the ledger rows are merged.
- `claude update` (the CLI on PATH is 2.1.183), then the user settings from the setup guide (B1).
- Physical iPhone run, when M3 is ready.
