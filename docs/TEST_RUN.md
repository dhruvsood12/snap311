# The one test run (M4)

**Note, 2026-12-23: this run happened on 2026-12-02.** Dhruv ran the commands in §4, and nothing was changed afterward ([decision](DECISIONS.md#2026-12-02)). The results are in [reports/final_eval.json](../reports/final_eval.json) and the [model card](../reports/MODEL_CARD.md), and the [test ledger](../reports/TEST_LEDGER.md) has the rows written before it. Everything below is the plan as it was written before the run, so "Ready", "Not run yet" and the steps still to do describe that day, not today.

**Ready.** The ViT-L experiment ended on val with neither backbone past its gate, so ens2 is the final model and the 2026-11-02 freeze holds (`docs/DECISIONS.md`, 2026-11-30). The three rows in `reports/TEST_LEDGER.md` are the ones §3.4 describes. Dhruv's commands in §4 are next.

**Not run yet.** Nobody has run a script on `data/test.csv` (`docs/DECISIONS.md`, 2026-11-02; the one baseline-id row a review agent saw is recorded there too). `reports/TEST_LEDGER.md` holds only the three pre-registered rows for this run, merged before any §4 command. The final model is `ens2-siglip2-dinov2-s13` (float32, T 0.865682, τ 0.776587, β 0, no flip), and the frozen-probe baseline is the ViT-B `siglip2-square` probe (`docs/DECISIONS.md`, 2026-11-30).

**Dhruv chose path B on 2026-11-03: the run includes the Claude zero-shot baseline** (`docs/DECISIONS.md`). Path A (no Claude, no spend) stays below for the record.

Who does what:
- Dhruv runs the three commands that read test (§4), once, in his main checkout of the repo with `.venv/bin/python`.
- Claude runs the val steps, writes the ledger rows, and does every git step: PRs, merges, `git pull` in that checkout, and committing the outputs. Dhruv runs no git commands.

## 1. The two paths
| | A. Without Claude | B. With Claude (chosen) |
|---|---|---|
| What test reports | The model with cluster-bootstrap CIs, and the ViT-B frozen probe (`siglip2-square`) on the 1,020-image subset | A, plus Claude zero-shot and the cascade (the model, and Claude when it abstains) on the same subset |
| Anthropic spend | None | Four runs: a 20-image val cost check, the 340-image val dev run, a 20-image test cost check, and the 1,020-image test batch (Batches API, half price). Each run reports its own cost from the API's usage counts. |
| Model card §4.2 | Claude rows say "not run" | Every row filled |

The model's own numbers are the same either way.

## 2. Pre-flight (val only)
```bash
.venv/bin/python eval/preflight_final.py
```
It runs, on val, the loaders and checks `final_eval.py` runs before it reads test: the Predictor, `final_eval.py`'s own parity check and the frozen probe. It skips the classes check and the Claude predictions file, and it uses batch 32 where `final_eval.py` uses 64. It writes `reports/test_preflight.json`, which is tracked. A rerun's changes to it are either committed through a PR or discarded with `git checkout -- reports/test_preflight.json` before the next pull. On `main` abc0ad8:
- `final_eval.py`'s parity check passes: max difference 2.0e-7 on 64 val images against a limit of 1e-4 (`final_eval_parity_check`).
- The frozen-probe baseline is `runs/probes/siglip2-square/head.npz` (gitignored), copied from the `val-logits` release (`probe.head_sha256_16`). On the 340 val dev images its logits agree with the released val logits on top-1 for 99.4% (`probe.vs_released_val_logits.top1_agreement`), with a max difference of 0.30. The served model shows the same kind of gap from training (`docs/DECISIONS.md`, 2026-11-01).
- No ledger row exists, and `reports/final_eval.json` does not exist (`ledger_has_final_eval_row`, `final_eval_json_exists`).

## 3. Val steps (Claude, path B)
Needs `ANTHROPIC_API_KEY` in the repo-root `.env`, from a capped, non-default Console workspace. The 34 training example images the prompt shows are fetched (`eval/prompts/zeroshot_examples.json`).
1. Cost check: `.venv/bin/python eval/claude_zeroshot.py dev --limit 20`. Check the printed cost per image, and that `stop_reasons` in `reports/claude_zeroshot_dev.json` are all `end_turn`.
2. Dev run: `.venv/bin/python eval/claude_zeroshot.py dev`. All 340 val dev images go to `reports/claude_zeroshot_dev.json` and `reports/claude_zeroshot_dev_predictions.csv`. The prompt (`eval/prompts/zeroshot_v1.txt`) and examples are already committed. They change only if the dev run shows a defect; that change is decided on val and recorded in `docs/DECISIONS.md`.
3. Before the ledger PR, commit the two dev outputs the way §5 commits the test outputs: a checksum backup, a worktree commit, then move the originals aside, pull and `shasum -c`. Done in #34.
4. Ledger: one PR adds all three test rows below before any test run. Claude builds each row from committed values, so no script reads a test file to print it:
   - `eval/claude_zeroshot.py` rows name the committed prompt's sha256 prefix (`prompt_sha(committed=True)[:8]`) and `n=20` or `n=1020`. 1,020 is the pre-registered subset size (`docs/archive/PLAN.md`).
   - The `eval/final_eval.py` row names `ens2-siglip2-dinov2-s13`.
   - Every row has "Dhruv" in the Who column and "yes" in Pre-registered, and no row contains the word "post-hoc", or the scripts would not match it.

   Claude merges it through the merge checklist and pulls it into the main checkout.

## 4. Test steps (Dhruv), in order
All three rows are merged before the first command runs, so every read of a test file is covered by a row. That includes `claude_zeroshot.py` counting the subset ids just before its row check.
1. Test cost check (20 subset images, fetched by the script):
   ```bash
   .venv/bin/python eval/claude_zeroshot.py test --limit 20
   ```
   It writes `reports/claude_baseline_first20.json`. Send Claude the printed line. Continue only if the cost is acceptable and `n_no_answer` is 0 or explained.
2. Test baseline (all 1,020 subset images, fetched by the script):
   ```bash
   .venv/bin/python eval/claude_zeroshot.py test
   ```
   It writes `reports/claude_baseline.json` and `reports/claude_baseline_predictions.csv`.
   - **It stops after printing `resume with: --batch-ids …`:** run the same command with that `--batch-ids` value. It collects the batches already paid for.
   - **It stops before printing that line:** don't rerun it. A rerun creates and pays for every batch again, and a partial `--batch-ids` list scores the missing images as no answer in a file that can't be redone. Tell Claude, who lists the batches already created and resumes with the full list.
   - **Before anything is committed,** Claude reads `n_no_answer` and `stop_reasons` in `reports/claude_baseline.json`. Errored or expired batch requests count as no answer. They are reported as they are, never rerun.
3. Test images, then the test evaluation:
   ```bash
   .venv/bin/python scripts/fetch_images.py --split test
   .venv/bin/python eval/final_eval.py --artifact artifacts/ens2-siglip2-dinov2-s13 --probe runs/probes/siglip2-square --logits-cache artifacts/test_logits.npz
   ```
   - `fetch_images.py` fetches all 4,372 test images (sha1-verified) into the gitignored `data/images/`. It exits 1 if any download failed; rerun it until it reports no failures.
   - `final_eval.py` writes `reports/final_eval.json` and `reports/confusion_matrix.png`. If it crashes after predicting, the same command reuses `artifacts/test_logits.npz` and doesn't predict again.

Path A would skip §3 and §4.1 to §4.2, and add `--without-claude` to the `final_eval.py` command.

## 5. After (Claude)
- Outputs are committed byte for byte. The main checkout stays on `main` throughout, because the guard hooks run from its working tree.
  1. Copy each output into a gitignored `artifacts/<run>/` folder and write its `SHA256SUMS`.
  2. Copy the outputs into a fresh worktree on a new branch, check them there with `shasum -c`, commit, and merge the PR through the checklist.
  3. In the main checkout, move (never delete) the untracked originals into `artifacts/<run>/originals/`, so the pull doesn't meet an untracked copy of a file the PR adds.
  4. `git pull --ff-only`, then check the pulled files with `shasum -c` against `SHA256SUMS`.
- No output is rerun, edited or deleted. The model card's `TBD`s are filled from `reports/final_eval.json`. Since β = 0, the headline is `without_geo_prior`.
- `artifacts/test_logits.npz` stays local and gitignored. Nothing is decided from it.
- Any later run is post-hoc: `--post-hoc`, its own ledger row containing "post-hoc", and labelled post-hoc everywhere.
