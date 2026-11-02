# Snap311 status

Milestone: M2 Pipeline (M1 Stabilize done Oct 29 2026). Every model choice is fixed on val; the Claude prompt and the one test run remain.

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
- On `main` (`5a91d9d`), locally: `verify_data.py` 0 failures; `guard_repo.py` 234 tracked files, 0 failures; `pytest eval/tests serve/tests` 64 passed with the real-model tests (61 passed, 1 skipped in an env without `timm`).

## Next
Every model choice is now fixed on val (`docs/DECISIONS.md`, 2026-11-02).
1. Claude zero-shot dev run on val (needs the Anthropic key), then freeze the prompt.
2. M4 prep: the ledger line and the exact sealed commands for Dhruv. The test set has never been run (`docs/DECISIONS.md`).
3. M3 app: end to end against the real model on the simulator, and the new design. Both are in progress in their own sessions and branches.

## Blocked
- `/report` end to end: needs the Anthropic key in the repo-root `.env`.
- The sealed test run: after the Claude zero-shot dev run freezes the prompt, or recorded as run without Claude.

## Waiting on Dhruv
- Put the Anthropic key in the repo-root `.env` (capped, non-default Console workspace).
- `claude update` (2.1.183 installed; cross-session messaging needs 2.1.224+), then the user settings from the setup guide (B1) and its Python env (A3).
- Physical iPhone run, when M3 is ready.
