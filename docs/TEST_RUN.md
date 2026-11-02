# The one test run (M4)

**Not run yet.** Nobody has read `data/test.csv`, and `reports/TEST_LEDGER.md` has no rows (`docs/DECISIONS.md`, 2026-11-02). Every model choice is fixed on val: `ens2-siglip2-dinov2-s13`, float32, T 0.865682, τ 0.776587, β 0, no flip.

Dhruv runs every command that reads test, once, from `/Users/dhruvsood/snap311` on an up-to-date `main` (`git pull --ff-only origin main`), with `.venv/bin/python`. Claude prepares and merges the PRs around it.

## 1. Decide: with or without the Claude baseline
| | A. Without Claude | B. With Claude |
|---|---|---|
| What test reports | The model with cluster-bootstrap CIs, and the best frozen probe on the 1,020-image subset | A, plus Claude zero-shot and the cascade (the model, and Claude when it abstains) on the same subset |
| Anthropic spend | None | Three runs: the val dev run (340 synchronous calls), a 20-image test cost check, and the 1,020-image test batch (Batches API, half price). Each run prints its cost from the API's usage counts. |
| Model card §4.2 | Claude rows say "not run" | Every row filled |

The model's own numbers are the same either way. Choosing A and wanting Claude later means a second `final_eval.py` run, and that run's numbers are post-hoc everywhere (`reports/TEST_LEDGER.md`).

## 2. Pre-flight (val only)
```bash
.venv/bin/python eval/preflight_final.py
```
It loads everything `final_eval.py` loads before it reads test, and writes `reports/test_preflight.json`. On `main` abc0ad8:
- `final_eval.py`'s own parity check passes: max difference 2.0e-7 on 64 val images against a limit of 1e-4 (`final_eval_parity_check`).
- The frozen-probe baseline is `runs/probes/siglip2-square/head.npz` (gitignored), copied from the `val-logits` release (`probe.head_sha256_16`).
  - On the 340 val dev images its logits agree with the released val logits on top-1 for 99.4% (`probe.vs_released_val_logits.top1_agreement`), with a max difference of 0.30.
  - A one-off float32 run on the CPU, not committed, gave the same 99.4%. So the gap is between this Mac and the training machine, not float16 on MPS. The served model shows the same kind of gap (`docs/DECISIONS.md`, 2026-11-01).
- No ledger row exists yet, and `reports/final_eval.json` does not exist (`ledger_has_final_eval_row`, `final_eval_json_exists`).

## 3. Path B only: run the Claude baseline
Needs `ANTHROPIC_API_KEY` in the repo-root `.env`, from a capped, non-default Console workspace.

1. **Dev cost check (val):**
   ```bash
   .venv/bin/python eval/claude_zeroshot.py dev --limit 20
   ```
   Read the printed cost per image, `stop_reasons` and the cache-check line. Every stop reason should be `end_turn`.
2. **Dev run (val):**
   ```bash
   .venv/bin/python eval/claude_zeroshot.py dev
   ```
   This writes `reports/claude_zeroshot_dev.json`, which Claude commits in a PR. The prompt (`eval/prompts/zeroshot_v1.txt`) and examples are already committed. They change only if the dev run shows a defect; that change is decided on val and recorded in `docs/DECISIONS.md`.
3. **Test cost check:**
   ```bash
   .venv/bin/python eval/claude_zeroshot.py test --limit 20
   ```
   The first call prints its ledger row and exits with status 2. Add the row (§4), then run the same command again. It writes `reports/claude_baseline_first20.json`.
4. **Test baseline:**
   ```bash
   .venv/bin/python eval/claude_zeroshot.py test
   ```
   It prints its own row the same way. It writes `reports/claude_baseline.json` and `reports/claude_baseline_predictions.csv`, and fetches the 1,020 subset images itself. If it stops, rerun it with the `--batch-ids` it printed.

## 4. Adding a ledger row (every test run)
1. Run the command. With no matching row, it reads nothing from test, prints the row and exits with status 2.
2. Send Claude the printed row. Claude puts it in `reports/TEST_LEDGER.md` with "Dhruv" in the Who column, merges it through the merge checklist, and you run `git pull --ff-only origin main`.
3. Run the same command again.

## 5. The test run
1. Print the row:
   ```bash
   .venv/bin/python eval/final_eval.py --artifact artifacts/ens2-siglip2-dinov2-s13 --probe runs/probes/siglip2-square --without-claude --logits-cache artifacts/test_logits.npz
   ```
   Drop `--without-claude` for path B. Then add the row (§4).
2. Fetch the test images (4,372, sha1-verified, into the gitignored `data/images/`):
   ```bash
   .venv/bin/python scripts/fetch_images.py --split test
   ```
3. Run the step 1 command again. It writes `reports/final_eval.json` and `reports/confusion_matrix.png`. If it crashes after predicting, the same command reuses `artifacts/test_logits.npz` and doesn't predict again.

## 6. After
- Don't rerun, edit or delete any output. Claude commits the outputs untouched in a PR, then fills the model card's `TBD`s from `reports/final_eval.json`. Since β = 0, the headline is `without_geo_prior`.
- `artifacts/test_logits.npz` stays local and gitignored. Nothing is decided from it.
- Any later run is post-hoc: `--post-hoc`, its own ledger row containing "post-hoc", and labelled post-hoc everywhere.
