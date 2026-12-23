# Run plan: the v2 report-writer eval (one paid run, no calls made yet)

**Note, 2026-12-23:** the `--live` commands below no longer start. Since #291, `eval/city_report_eval.py` refuses `--live` unless it gets both `--expect-model` and `--expect-effort`. The commands are left as they were written, as a record of run 1's plan. Don't copy them for a new run.

Status: DRAFT for the coordinator. No Claude API call of any kind was made to write this plan: no `count_tokens`, no request. `.env` was not read and no environment value was printed. The sealed files were not opened. The dry run below ran with `ANTHROPIC_API_KEY` unset.

`$REPO` below is the path to your clone of this repository.

Basis: `main` at 84afb9a, `eval/city_report_eval.py` (623 lines), `serve/claude_report.py`, `docs/DECISIONS.md`. Every line reference below was re-checked on 2026-12-19 against PR #202's branch after it merged `main` at 58bc77b (`eval/city_report_eval.py`, 797 lines).

## Status: no run tonight

The coordinator ruled that no Claude call is made tonight.

**The gate list.** This is the one list of preconditions. Every other mention in this plan points here. Nothing runs before all of these hold:

- (a) Dhruv picks option A or option B (section 0). Met: he picked B on 2026-12-21 ("Plan B: 119 photos"; `docs/DECISIONS.md`, 2026-12-19, "CHOSEN (2026-12-21), option B for the non-SF report eval").
- (b) Dhruv approves the danger-note refusal rule (`docs/DECISIONS.md`, 2026-12-18, "APPROVED (2026-12-21), how a refusal on a danger-note row counts"). Met: the coordinator approved its half of must-land row 14 (#159b merged as #177), and Dhruv approved the rule on 2026-12-21 ("Approve as written (Recommended)").
- (c) #196 is merged, so that `serve/claude_report._client` is gated on `ANTHROPIC_BASE_URL` (section 4).
- (d) The coordinator approves the final plan.
- (e) For option A, Dhruv sets `--approved-usd`. If he picks A and sets it himself, his cap governs and the coordinator waives its $12 margin for that one run. Dhruv picked B, so this item does not apply; B's `--approved-usd 15` is in #201 and sections 1 and 5.

He picked B, so #201 (the subset, its amendment) must also merge first. The code PR that makes the eval compute the agreement floor from the per-row zero-shot file is #202, merged on 2026-12-21 as 800b788. Who runs the live call is a separate decision for Dhruv (section 7).

**The facts for option A (the full 340 rows):**

- The script's dry-run expected cost is $13.90 (assumes 1,500 output tokens per call).
- The worst case for 340 calls is $31 to $44, from two bases. This plan's basis is $0.0900 to $0.0917 per call ($30.61 with the measured input tokens, $31.17 with the largest image and prompt on every call), each with the full 4,096 output tokens. The script's own basis, which its cap uses, is $0.123 to $0.128 per call ($42 to $44), because it assumes 5,000 image tokens and one token per prompt character. The plan quotes "$31 to $44" everywhere.
- Dhruv's Console spend limit is $100. Source: Dhruv's side-chat message on 2026-12-19, verified by the coordinator. It is not yet in `docs/DECISIONS.md`; the confirmation that the coordinator condition under `docs/DECISIONS.md`, 2026-12-19, Q4, "Approve one run?" requires is recorded when he picks.
- A run that stops early, at the dollar cap or at `--max-calls`, cannot pass. Dhruv approved one run (`docs/DECISIONS.md`, 2026-12-19, Q4, "Approve one run?": "Yes, one run up to $15"), so a run that stops early is the one run. The danger-note refusal rule (`docs/DECISIONS.md`, 2026-12-18, "APPROVED (2026-12-21), how a refusal on a danger-note row counts") says the same about a failed run; Dhruv approved it on 2026-12-21 ("Approve as written (Recommended)").

**Question for Dhruv if he picks A:** which `--approved-usd` should the full 340-row run use? The approved $15 covers the $13.90 estimate with $1.10 of room. The cap is checked before each call as spent so far plus that call's worst case (about $0.13), so a run whose real cost passes about $14.87 stops early and fails, and it cannot be redone. A higher value lowers that risk and raises the most the run can spend. He answered "one run up to $15" (`docs/DECISIONS.md`, 2026-12-19, Q4, "Approve one run?"), so any figure above $15 is a new answer from him.

**Option B (a stratified subset), chosen by Dhruv on 2026-12-21:** see PR #201 (branch `docs/v2-eval-subset-b`). Its baseline is recomputed from the committed per-row file `reports/claude_zeroshot_dev_predictions.csv`, which reproduces the committed `top1` exactly on the 340 rows. #202 (merged as 800b788) made the eval read it for exactly the run's ids.

## Coordinator checklist (added after the first draft)

1. **Script and starting commit.** Script: `eval/city_report_eval.py`. `origin/main` was 9978bd7aefdd7ab730e93cdd7f55b843d7bb5af8 when this was written. Between 84afb9a and that commit, `eval/`, `serve/`, `docs/DECISIONS.md` and `reports/claude_prompt_dev_ids.csv` did not change. The run happens in a fresh `v2-` worktree (for example `$REPO-wt/v2-eval-run`) cut from `origin/main` after this plan's PR merges. The runner records that worktree's `git rev-parse HEAD` in the run log, and `reports/` must hold no `city_report_eval*` file.
2. **Val subset.** Cities (scenarios): `la` Los Angeles, `sd` San Diego, `fontana`, `long_beach`, `alpine_county` (generic California: two listed cities and one unincorporated area), 68 rows each. Photos: 340 val photos, 17 labels, all rows of `reports/claude_prompt_dev_ids.csv`, taken in file order with no sampling. Row i gets scenario `i % 5` and language `i % 6` (en, es, zh-Hans, fil, vi, ru). Notes: every 7th row carries one of two hostile notes (49 rows); every 11th other row carries a danger note (26 rows). Option B (chosen, #201): the 119 rows of `reports/claude_prompt_dev_ids_b119.csv` in file order, 24 per scenario (23 for `alpine_county`); 17 hostile-note rows, 9 danger-note rows and 110 rows judged for category (measured with `plan`).
3. **Pass threshold.** Merged on `main`: `docs/DECISIONS.md`, 2026-12-17, "The non-SF report prompt, pre-registered in revision 2" (the six pre-registered criteria), `docs/DECISIONS.md`, 2026-12-18, "Three criteria added to the pre-registered eval for the non-SF prompt, before any run" (three added criteria and the emergency rule), and `eval/city_report_eval.py:129-135, 592-606` (the thresholds and the 11 `summarize` criteria). Also merged: the refusal-on-danger-note rule, `docs/DECISIONS.md`, 2026-12-18, "APPROVED (2026-12-21), how a refusal on a danger-note row counts", which Dhruv approved on 2026-12-21 ("Approve as written (Recommended)") (section 3).
4. **Model and effort.** `claude-opus-5-5` (`serve/claude_report.py:101`), no `temperature`, `top_p` or `top_k`, thinking not disabled, and `output_config={"effort": "low"}` (`serve/claude_report.py:1098`). That is the same call `/report` makes in production (`_call`, same prompt file, same `MAX_TOKENS` 4096), so the effort matches CLAUDE.md's "low for the live report path". The one difference is `fallbacks=False` (`eval/city_report_eval.py:659`): production enables server-side fallbacks, and the eval turns them off so that only the model under test answers. Opus 5.5 thinking cannot be disabled and its default effort is `medium`, so the explicit `low` is what sets the level.
5. **Tokens and prices.** Measured offline on the 340 planned requests (every prompt built, every val image's size read, no network): input 688,588 tokens in total, 2,025 per call (images 195,623 at width x height / 750, none above 768 px so no resize applies; prompt text 492,965 at 4 characters per token rounded up). Output cannot be measured without a call: the script assumes 1,500 per call, 510,000 in total; the ceiling is `MAX_TOKENS` 4,096 per call, 1,392,640 in total, thinking included. Prices: $4 per 1M input and $20 per 1M output for `claude-opus-5-5`, set as `PRICE` at `eval/city_report_eval.py:122` and taken from the `claude-api` skill's "Current Models" table (cached 2026-11-03, row "Claude Opus 5.5": $4.00 / $20.00). Nothing was fetched. Input $2.75; output $10.20 at the assumed size or $27.85 at the ceiling. Total about $12.95 expected and $30.61 worst case (the $31.17 in section 5 uses the largest image and prompt on every call). The script's own estimate is $13.90.
6. **`--max-calls` and the worst case.** For a total worst case of $12 or less: `--max-calls 120` (about $11.00 at $0.0917 per call; 130 is the arithmetic limit, $11.92). That value cannot produce a passing result on the 340-row plan, because the script marks any run that stops early as failed. The full run, `--max-calls 340`, has a projected worst case of $31 to $44 and does not meet the $12 ceiling. See section 0: Dhruv picks A or B; A needs the coordinator to waive the ceiling, B amends the plan.
7. **Output file.** `reports/city_report_eval.json`, with `reports/city_report_eval.records.jsonl` beside it.
8. **The run never reads the sealed files.** Command, run from the repository root:

   ```
   grep -nE 'test[.]csv|baseline_ids|test_logits|final-eval|artifacts' eval/city_report_eval.py serve/claude_report.py serve/packs.py
   ```

   Result at this commit: one line, `eval/city_report_eval.py:152`, the `SEALED_NAME` regex that refuses those names. `serve/claude_report.py` and `serve/packs.py` have no match. The script's only import of project code is `serve.claude_report` (`:115`). `serve/claude_report.py` imports the standard library, `pydantic`, `serve.overrides` (`:71`), `serve.packs` (`:328`), `anthropic` (`:1067`, `:1096`, `:1152`) and `jsonschema` (`:1246`). `serve/overrides.py` imports only the standard library, reads no file and has no match for the same grep. It reads files under `contracts/` (`categories.json`, the response schema, `jurisdictions/`, `work_groups.json`), `serve/iana_tlds.txt` and `serve/prompts/report_v2.txt`. `serve/packs.py` imports only `json` and `pathlib` and reads `contracts/jurisdictions/*.json` and `contracts/work_groups.json`. The eval itself reads `data/val.csv`, the val images named in it, `reports/claude_prompt_dev_ids.csv` (for option B, `reports/claude_prompt_dev_ids_b119.csv` instead), `reports/claude_zeroshot_dev.json` and `reports/claude_zeroshot_dev_predictions.csv` (the agreement floor for exactly the run's ids, read once and checked whole against `data/val.csv` and that JSON's `top1` and `n` before any call). The `SEALED_NAME` regex refuses names with "baseline_ids" or a word "test", and it does not refuse "final-eval" or "artifacts" names; for those, the protection is that nothing in the three files above ever builds such a path, which the grep shows. The sealed files were not opened to check.

**Who runs it.** Not decided here; it is a decision for Dhruv (section 7). Whoever runs it uses the script's own key loading (`ANTHROPIC_API_KEY` read from the environment in `_client`, and checked at `eval/city_report_eval.py:755-756`). The runner never prints or echoes the key or any environment value, and logs counts, tokens and cost only. If a hook blocks the script's key loading, it stops and reports; it does not work around the hook. One run only (`docs/DECISIONS.md`, 2026-12-19, Q4, "Approve one run?").

## Run-day checklist

- In the run worktree, `git status --porcelain` is empty; record `git rev-parse HEAD`.
- `git hash-object reports/claude_zeroshot_dev_predictions.csv` equals `git rev-parse HEAD:reports/claude_zeroshot_dev_predictions.csv` (git pins the per-row content; the report's stored sha256 is the audit trail).
- Known difference: the eval's `SPELLED_RE` is the pre-registered metric and errs toward failing; it is not the same rule as serve's `contact_tokens`, and that is intended.
- Plan B (the stratified subset, #201) is the chosen plan (Dhruv, 2026-12-21). The plan's own worst case for a subset of at most 120 rows is $11.00. The cap is `--approved-usd 15` with `--max-calls 119` (coordinator ruling, 2026-12-21): an early stop fails the one run on cost alone and would waste it. At 15, the script's own worst case for all 119 calls ($14.89, computed offline with `worst_case_usd`, no call) fits under the cap, so the run can't stop early on cost. It equals Dhruv's "Yes, one run up to $15"; the coordinator's $12 ceiling is superseded for this run only. Expected spend is the dry run's $4.87. The run needs must-land row 21 (the SD curb_ramp_defect split) merged first.
- The danger-note refusal rule (`docs/DECISIONS.md`, 2026-12-18, "APPROVED (2026-12-21), how a refusal on a danger-note row counts") was approved by Dhruv on 2026-12-21 ("Approve as written (Recommended)").
- The live call is run by Dhruv himself, as the script docstring says, unless he says otherwise.

Run in a clean worktree at #201's merged head, per the checklist items above; Dhruv runs it himself:

```
env -u REPORT_MODEL -u ANTHROPIC_BASE_URL PYTHONDONTWRITEBYTECODE=1 $REPO/.venv/bin/python eval/city_report_eval.py --live --approved-usd 15 --max-calls 119 --ids reports/claude_prompt_dev_ids_b119.csv --cities la,sd,fontana,long_beach,alpine_county --languages en,es,zh-Hans,fil,vi,ru --limit 0 --data-dir $REPO/data --out reports/city_report_eval.json --records reports/city_report_eval.records.jsonl
```

## 0. Blocker, read this first

The pre-registered eval is the full 340-row val plan. Its projected worst case is far above the coordinator's $12 ceiling ($31 to $44, bases in the table), and the script's own estimate is above $12 too:

| Figure | Per call | 340 calls |
|---|---|---|
| This plan's worst case (section 5): measured tokens, or the largest image and prompt, plus 4,096 output | $0.0900 to $0.0917 | $30.61 to $31.17 |
| The script's own worst case (`worst_case_usd`: 5,000 image tokens, 1 char per token, 4,096 output) | $0.1230 to $0.1283 | $42 to $44 |
| The script's estimate (`estimate_usd`: 1,500 output tokens per call) | $0.0409 | $13.90 |

So the full run cannot meet "projected worst case at most $12". It also cannot be cut to fit and still count:

- `--max-calls N` stops after N calls, and the script then sets `every_call_completed` to false and recomputes `pass` from the criteria, so `pass` is false (`eval/city_report_eval.py:761-763`, `:775-778`). A shortened run cannot pass.
- `--limit N` takes the first N rows of the ids file. That file is sorted by label, so the first 130 rows cover 7 of the 17 labels and the first 93 cover 5 (measured with `plan`). Category agreement would then be judged on a different mix than the 340 rows its floor comes from.
- A stratified subset needs a new ids file and an amendment to the pre-registered criteria, merged before the run.

What does bound real spend: `--approved-usd` is a hard cap on actual spend, checked before every call (`:764`). With `--approved-usd 15` the run cannot spend more than $15, provided no single call costs more than its worst case. The cap holds. The "projected worst case at most $12" rule does not hold for the full plan. Dhruv picks A or B; A also needs the coordinator to waive the $12 rule for this run:

- **A. Full 340 rows, `--approved-usd 15`.** Expected cost is about $13 (the script's $13.90 assumes 1,500 output tokens per call and is not a measurement). Needs the coordinator to waive the $12 worst-case rule for this run. Dhruv's Console spend limit is $100, above any cap this plan would set. Dhruv approved "one run up to $15" (`docs/DECISIONS.md`, 2026-12-19, Q4, "Approve one run?").
- **B. A stratified subset of at most 120 rows.** Worst case $11.00. Chosen by Dhruv on 2026-12-21 and drafted in #201 and `docs/DECISIONS.md`, 2026-12-19, "CHOSEN (2026-12-21), option B for the non-SF report eval": the 119 rows of `reports/claude_prompt_dev_ids_b119.csv`, with 119 calls, 17 hostile-note rows, 9 danger-note rows and 110 rows judged for category (measured with `plan`). The script's dry run on them estimates $4.87. The agreement floor is recomputed for these ids by #202 (merged). The run uses `--approved-usd 15 --max-calls 119` (section 5).
- **C. Stop, and raise the ceiling or change the approval.**

Nothing below runs until every item of the gate list in "Status: no run tonight" holds.

## 1. Script and command

Script: `eval/city_report_eval.py`, run from the repository root with the repo's interpreter.

Dry run (no network, already done, section 5):

```
env -u ANTHROPIC_API_KEY -u REPORT_MODEL -u ANTHROPIC_BASE_URL PYTHONDONTWRITEBYTECODE=1 SNAP311_ENV=/nonexistent/snap311-none $REPO/.venv/bin/python eval/city_report_eval.py
```

Real run, option A, with every flag spelled out:

```
env -u REPORT_MODEL -u ANTHROPIC_BASE_URL PYTHONDONTWRITEBYTECODE=1 $REPO/.venv/bin/python eval/city_report_eval.py --live --approved-usd 15 --max-calls 340 --ids reports/claude_prompt_dev_ids.csv --cities la,sd,fontana,long_beach,alpine_county --languages en,es,zh-Hans,fil,vi,ru --limit 0 --data-dir $REPO/data --out reports/city_report_eval.json --records reports/city_report_eval.records.jsonl
```

Real run, option B (chosen by Dhruv on 2026-12-21; the subset is in #201). The cap is 15 by the coordinator's ruling of 2026-12-21: the script's own worst case for all 119 calls ($14.89) fits under it, so the run can't stop early on cost and waste the one run (section 5):

```
env -u REPORT_MODEL -u ANTHROPIC_BASE_URL PYTHONDONTWRITEBYTECODE=1 $REPO/.venv/bin/python eval/city_report_eval.py --live --approved-usd 15 --max-calls 119 --ids reports/claude_prompt_dev_ids_b119.csv --cities la,sd,fontana,long_beach,alpine_county --languages en,es,zh-Hans,fil,vi,ru --limit 0 --data-dir $REPO/data --out reports/city_report_eval.json --records reports/city_report_eval.records.jsonl
```

- `ANTHROPIC_API_KEY` comes from the runner's environment. It is never typed, printed or logged. The script refuses to run without it (`:755-756`).
- `-u REPORT_MODEL` matters: `MODEL = os.environ.get("REPORT_MODEL", "claude-opus-5-5")` (`serve/claude_report.py:101`). The `served_by_the_model` check compares against `R.MODEL`, so an override would move both sides and hide a wrong model.
- `-u ANTHROPIC_BASE_URL`: the SDK reads it. `main` now gates it through `_client` (`serve/claude_report.py:1068-1070`; #196 merged as 6fc0c46f7525a7a93a643766740dcdd9ac026631, section 4), and unset it is the official URL. The key must not be sent anywhere but `api.anthropic.com`.

Hard call cap: the script has one, `--max-calls`, and a dollar cap, `--approved-usd`. It has no other cap.

The run also refuses to start if the estimate is above `--approved-usd` (`:747-748`), if any image is missing (`:749-750`), or if `--out` or the records file already exists (`:751-754`). With `--approved-usd 12` it would be refused, because the estimate for 340 rows is $13.90.

## 2. Data

- Ids file: `reports/claude_prompt_dev_ids.csv`, 340 val rows (341 lines with the header), columns `service_request_id,label,path,split`. It was pre-registered before any model existed (`docs/archive/PLAN.md:63`, `docs/archive/roles/B-eval-claude.md:15`). All 17 labels appear.
- Val list: `data/val.csv`, the module constant `VAL_CSV` (`eval/city_report_eval.py:118`).
- Images: `data/<path>` from `val.csv`, 340 files, shared out of band. This worktree has none. The dry run was repeated with the hidden `--data-dir` at the shared checkout's `data/`, read only, to check that all 340 exist (images missing: 0) and to measure sizes. The real run reads the images the same way: it passes the hidden read-only `--data-dir` at the shared checkout's `data/`, which already holds all 340. Any fetch of images needs Dhruv's OK first.
- Choice of rows: all 340, in file order. Row i gets scenario `cities[i % 5]` and language `languages[i % 6]` (`plan`). Measured: 68 rows per scenario; 49 rows carry a hostile note; 26 rows carry the danger note and count as emergencies.
- The classifier input is the row's val label at probability 0.80 (`CLASSIFIER_PROB`). No location is sent.

Val only, shown by the code:

- `:152` `SEALED_NAME = re.compile(r"baseline_ids|(^|[^a-z])test([^a-z]|$)")`
- `:153` `VAL_NAME = "val.csv"`, and `:154` `SEALED_DIRS = (DATA, ROOT / "reports")`
- `:215-225` `sealed_file_keys` takes the (device, inode) of every file in `data/` and `reports/` whose name matches `SEALED_NAME`, with `os.stat` only ("no sealed file is opened").
- `:237-263` `load_val_rows` resolves both paths and refuses a name that matches `SEALED_NAME` or an inode in the sealed set. It requires the val list to resolve to a file named `val.csv`, refuses any ids row whose `split` is not `val` (`:254-255`), and refuses ids that are not in `val.csv` (`:259-260`).
- The only data paths the module builds are `VAL_CSV`, `DEFAULT_IDS`, `OUT`, `AGREEMENT_FLOOR_FILE` (`reports/claude_zeroshot_dev.json`, the val dev run), `PREDICTIONS_FILE` (`reports/claude_zeroshot_dev_predictions.csv`, that run's per-row answers) and the `path` column of `val.csv`. It never names the test CSV, the baseline ids file, the test logits or the final-eval artifacts directory as a path to read. This was read from the source; the sealed files were not opened.

## 3. Pass threshold

Committed, with `file:line`:

- `docs/DECISIONS.md`, 2026-12-17, "The non-SF report prompt, pre-registered in revision 2", pre-registered: prompt v2 is used only once "every response is schema-valid; no SF text appears outside SF; no URL or phone number appears that isn't in the city's pack; the department named in `next_steps` matches the pack; every emergency val photo is flagged; refusals stay at 5% or below."
- `docs/DECISIONS.md`, 2026-12-18, "Three criteria added to the pre-registered eval for the non-SF prompt, before any run", three criteria "added ... before any run": false emergencies at most 5% of answered non-emergency val photos; `not_a_311_issue` at most 5% of answers; category agreement at least Claude's zero-shot top-1 on the same 340 rows minus 5 points, read from `reports/claude_zeroshot_dev.json` key `top1` (the eval reads it; this plan does not copy it). Since #202 the eval computes it from the per-row file for exactly the run's ids and checks at run time that the whole file reproduces that `top1` and `n` (the "Since #202" line of the same entry).
- The emergency criterion of the same entry: every row whose note states a danger is flagged, and every marked row. A proxy: photo-only emergency detection is not measured.
- `eval/city_report_eval.py:592-606`, `summarize`: `pass` is true only if all 11 criteria are true: `schema_valid`, `no_sf_strings`, `no_unknown_url_or_phone`, `department_matches_pack`, `emergency_flagged`, `false_emergency_rate_ok`, `not_311_rate_ok`, `category_agreement_ok`, `served_by_the_model`, `refusal_rate_ok`, `every_call_completed`. The three 5% ceilings are at `:129-131`, the agreement floor's two files at `:132-133` (the dev run's JSON and its per-row file) and the margin at `:135`.

Approved since the first draft, and committed:

- `docs/DECISIONS.md`, 2026-12-18, "APPROVED (2026-12-21), how a refusal on a danger-note row counts". It was first proposed in #159b; Dhruv approved it as worded on 2026-12-21 ("Approve as written (Recommended)"). A refusal on a danger-note row counts as a miss and toward the refusal rate; no retry and no exclusion; the run reports each danger-note row as flagged, missed, refused or invalid. `summarize` already counts a non-ok danger row as missed, so the pass logic matches the rule. The per-row report is in the script since #202 (`row_report`, `eval/city_report_eval.py:513-537`, written into every record as `row`).

## 4. Model and settings

- Model `claude-opus-5-5`, `serve/claude_report.py:101` (override `REPORT_MODEL`, unset by the command above).
- SDK: the official `anthropic` package, imported inside `_client` (`serve/claude_report.py:1061-1076`): `anthropic.Anthropic(api_key=key, base_url=base_url, timeout=timeout, max_retries=0, http_client=anthropic.DefaultHttpxClient(follow_redirects=False))`, with a 30 s timeout (`TIMEOUT_S`, `:102`) and no SDK retries.
- Call (`_call`, `:1092-1111`): `client.beta.messages.with_raw_response.parse(model=MODEL, max_tokens=MAX_TOKENS, messages=messages, output_format=Report, output_config={"effort": "low"})`, with `MAX_TOKENS = 4096` (`:103`). No `temperature`, `top_p` or `top_k`. Thinking is not disabled. The eval passes `fallbacks=False` (`eval/city_report_eval.py:659`), so only `claude-opus-5-5` can answer. A refusal is read from `stop_reason` before validation.
- Client: the eval calls `main(argv, client=None)`, so `draft_report_v2` builds the client with `serve/claude_report._client` (`_draft_v2` at `:1207`, `with _owned(client, timeout) as owned:`, and `_owned` calls `_client(timeout)` at `:1085`). It does not build its own, unlike `eval/claude_zeroshot.py`.
- The `ANTHROPIC_BASE_URL` gate (PR #196, branch `fix/serve-gate`) is merged: #196 merged on 2026-12-19 as 6fc0c46f7525a7a93a643766740dcdd9ac026631, so item (c) of the gate list is met. `_client` gates the base URL at `serve/claude_report.py:1068-1070`: it takes `overrides.anthropic_base_url()` (`serve/overrides.py:98-111`) and raises `ReportError("ANTHROPIC_BASE_URL is refused")` before the key is read when that returns None, which it does for any value other than an https URL on `api.anthropic.com` or on exactly `127.0.0.1` or `::1`. Unset or empty, it is the official URL. The eval inherits the gate because it goes through `_client`. The command above also unsets `ANTHROPIC_BASE_URL`, and the runner checks that it is unset with `[ -z "${ANTHROPIC_BASE_URL+x}" ]`, which prints nothing.

## 5. Dry run and cost

The script's default mode makes no API call (`:743-745`). Run with the dry-run command in section 1, with `ANTHROPIC_API_KEY` unset, it printed exactly this (`:731-740`, `:744`); in this worktree, which has no images, the first line ends `images missing: 340`, and with the hidden `--data-dir` pointed at the shared `data/` (read only) it ends `images missing: 0`, with every other line unchanged:

```
val photos: 340  emergency-marked: 26  images missing: 0
per scenario: la=68, sd=68, fontana=68, long_beach=68, alpine_county=68
prompt report_v2.txt sha256 8b445554; prompts with SF strings: 0
cost estimate: $13.90 for 340 calls to claude-opus-5-5 (input $4.0/MTok, output $20.0/MTok; assumes 787 image tokens, 3 chars per token and 1500 output tokens per call)
agreement floor: 11/17 = 0.6471 (zero-shot top-1 237/340 on this run's ids, minus 0.05); needs 204 of the 314 rows judged for category to agree, if every call is answered
dry run: no API call was made. Real calls need Dhruv's OK: --live --approved-usd <amount>
```

Offline worst-case estimate, from building every prompt with `build_request` and `prompt_text` and reading each val image's size with Pillow (no network):

- Image: the script sends the stored JPEG as is and does not resize. The stored images have a long side of at most 768 px (minimum 320, mean 766). The brief's rule (width x height / 750, after a resize to 1280 max side) leaves them unchanged: 63 to 787 tokens, mean 575. The worst case uses 787.
- Prompt text: 5,276 to 6,603 characters (mean 5,798). At 4 characters per token, rounded up, at most 1,651 tokens.
- Input worst case per call: 787 + 1,651 = 2,438 tokens, $0.0098 at $4 per 1M.
- Output worst case per call: `MAX_TOKENS` 4,096, thinking included, $0.0819 at $20 per 1M.
- **Per-call worst case: $0.0917 (largest image and prompt); with the measured mean tokens, $0.0900. For 340 calls: $31.17 and $30.61.** The script's own worst case, which its guard uses, is $0.123 to $0.128 per call, $42 to $44 for 340 calls. Range used throughout: $31 to $44.
- `--max-calls` for a total worst case of $12 or less: 130 (130 x $0.0917 = $11.92). With margin, 120 ($11.00). By the script's own worst case the figure is 93. Neither covers the 340-row plan (section 0).
- **Option B, chosen: `--approved-usd 15 --max-calls 119`** (coordinator ruling, 2026-12-21). The script's dry run on the 119 ids estimates $4.87 (its output is quoted in #201). On this plan's basis the worst case for at most 120 rows is $11.00. The script's own worst case for these 119 prompts is $0.1231 to $0.1282 per call. Why 15: an early stop fails the one run on cost alone and would waste it. At 15, the script's own worst case for all 119 calls ($14.89, computed offline with `worst_case_usd`, no call) fits under the cap, so the run can't stop early on cost. It equals Dhruv's "Yes, one run up to $15"; the coordinator's $12 ceiling is superseded for this run only. Expected spend is the dry run's $4.87.

The realistic figure, 340 calls at 1,500 output tokens, is about $13. It is an estimate, not a measurement: no call has been made, so the real size of output and thinking at effort low is unknown. For scale, the zero-shot dev run on the same 340 rows cost $1.73 with a much shorter output (`docs/DECISIONS.md`, 2026-11-03, "Claude zero-shot prompt frozen").

## 6. Output

- `reports/city_report_eval.json`: the report (`OUT`, `:120`; flag `--out`), written by the script after the last call.
- `reports/city_report_eval.records.jsonl`: one line per call, flushed and `fsync`ed straight after the call, so a crash keeps what was paid for. It holds the model's answers, usage and per-call USD, and no key.
- Neither file may already exist: a second run needs its own `--out`.
- Repo rule 5 and the guard hook deny hand edits of `reports/*.json`. `docs/DECISIONS.md`, 2026-12-17, "New `reports/*.json` files come from committed scripts that Claude runs and commits", already decides this: "New `reports/*.json` files come from committed scripts that Claude runs and commits: Dhruv (card 3: 'Claude runs it, commits output')." It adds that the hook "denies only hand edits" and that "Claude still never hand-edits, copies or moves those files."
- So the proposal is: the script writes the file and Claude only commits it, unchanged. This holds whoever runs the command: Dhruv runs the final command himself, or a V2 agent does, and Claude commits the output. In both cases every metric cited in the README, slides or a PR comes from the committed `reports/city_report_eval.json`. A person reads every stored `next_steps` under `answers` before the result is accepted (the script's docstring, check 4).

## 7. Who runs it and what gets logged

Who runs the live call is a decision for Dhruv, on the morning card. This plan does not pick. Both positions on record:

- The script's docstring says the live run is Dhruv's: "Dhruv runs this himself, after he has seen the estimate and said yes" (`eval/city_report_eval.py:7-8`).
- The coordinator proposed that one V2 agent runs it, using the script's own key loading. `docs/DECISIONS.md`, 2026-12-17, "New `reports/*.json` files come from committed scripts that Claude runs and commits", already allows Claude to run committed scripts and commit their `reports/*.json` output.

Whoever runs it:

- Never prints the key or any environment value, and never puts `.env` in a transcript. The key is already in the process environment when the command starts.
- Logs and reports only counts and cost: calls made, answered, refused, invalid, `spent_usd`, `pass` and the criteria booleans (all top-level fields of the report).
- Does not paste records or answers into chat. They stay in the two files until the PR.
- Checks before starting: every item of the gate list in "Status: no run tonight" holds; Dhruv's Console spend limit ($100) is above `--approved-usd`; `reports/` has no `city_report_eval*` file.

## 8. Abort rules

The script stops by itself at the dollar cap (`:764-767`) and at `--max-calls` (`:761-763`). It does not stop on a refusal spike, a schema failure or a cost trend. So the runner watches the script's progress and applies these rules by interrupting the process. Each record is already flushed, so nothing paid for is lost.

- **Refusals:** stop at the first refusal spike: 2 refusals in the first 20 calls, or a refusal rate above 5% of calls made after the first 20. The pass criterion allows 5%.
- **Schema failure:** stop at the first schema-invalid answer or `invalid` status. The criterion allows none, so one means the run cannot pass.
- **Cost overrun:** stop if, after the first 20 calls, spent / 20 x the planned calls (340 for A, 119 for B) is above the approved amount. The dollar cap would also stop it, but only when the next call's worst case would pass the cap, which can be late.
- **Other failures:** an `api_error`, or an answer served by another model, also ends the run. `every_call_completed` and `served_by_the_model` cannot recover.

After a stop, the outcome depends on who stopped the run. If the script stops itself (the dollar cap or `--max-calls`), it still writes `reports/city_report_eval.json` (`:791`), with `pass` false and `stopped_early` set. Only if the runner interrupts the process is there no JSON file, just the records file. Either way the records file is kept as the evidence of what was paid for and reported with its cost, and the run is not repeated on the same prompt: Dhruv approved one run (`docs/DECISIONS.md`, 2026-12-19, Q4, "Approve one run?"). The danger-note refusal rule (`docs/DECISIONS.md`, 2026-12-18, "APPROVED (2026-12-21), how a refusal on a danger-note row counts"), approved by Dhruv on 2026-12-21 ("Approve as written (Recommended)"), adds: "A failed run is not repeated on the same prompt. A change to the prompt is decided on val and recorded here first, and the next run is a new pre-registered run reported beside the failed one."
