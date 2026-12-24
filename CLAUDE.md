# CLAUDE.md: rules for every Claude session in this repo

Snap311 turns a resident's photo of an SF street problem into a ready-to-file 311-style report. A fine-tuned SigLIP 2 + DINOv2 ensemble (`ens2-siglip2-dinov2-s13`) names the category and usual agency or abstains. Live DataSF data adds nearby open reports and typical fix time. Claude writes the report in the resident's language plus English. Reports appear on a live Convex map. Snap311 never files to SF 311.

Snap311 is Dhruv Sood's project. It grew out of a Cal Hacks 13.0 project (October 2026), and Dhruv develops it with Claude. These rules keep the work honest and keep `main` working. They override convenience. Hooks in `.claude/hooks/` and deny rules in `.claude/settings.json` enforce most of them; if one blocks you, treat its reason as an instruction, change approach or ask Dhruv, and never work around it.

**Read first:** `docs/STATUS.md` (where things stand), `docs/archive/PLAN.md` (the original goal, architecture and evaluation protocol; "PLAN §n" in code and docs means this file), `CONTRIBUTING.md`. `docs/archive/roles/` describes the hackathon split and is kept for the record.

## Layout
- `mobile/` Expo React Native app. `convex/` Convex functions for the live map.
- `serve/` FastAPI: `/health`, `/classify`, `/context`, `/jurisdiction`, `/report`, `/map/save`, `/map/confirm`. `serve/tests/` holds the contract tests.
- `ml/` training and inference (`ml/infer.py` Predictor). `eval/` metrics, calibration, Claude zero-shot, the sealed final eval.
- `contracts/` JSON schemas, categories and examples. `data/` frozen splits. `reports/` committed metric JSON and `TEST_LEDGER.md`.
- `scripts/` data tooling: `verify_data.py`, `guard_repo.py`, `fetch_images.py`.
- `docs/` `STATUS.md` (live status), `DECISIONS.md` (dated decisions with evidence), `WHY.md` (why this approach), `RELEASE.md`, runbooks, `evidence/` (committed review reports and screenshots), and `archive/` (retired docs: the original plan, the hackathon roles, the Devpost draft and the Oct 29 audit).

## Hard rules
1. **Never push to `main`.** Branch as `feat/`, `fix/`, `chore/` or `docs/`, one concern per PR, using the template. Claude merges its own PRs once the merge checklist in `CONTRIBUTING.md` passes, one PR per command, with `gh pr merge <n> -R dhruvsood12/snap311 --merge --delete-branch --match-head-commit <tested sha>`; never `--squash`, `--rebase`, `--admin` or `--auto`. Never force-push. Still ask Dhruv first for decisions about the model, calibration or the test set, before spending Anthropic credit, and before anything public or destructive.
2. **The test set is sealed.**
   - Only `eval/final_eval.py` and `eval/claude_zeroshot.py` read `data/test.csv` or `reports/claude_baseline_ids.csv`. `scripts/` builds, audits and fetches the split. Never open, grep, sample, count or @-mention either file.
   - Every model, threshold, calibration, geo-prior and prompt decision is made on **val** and recorded in `docs/DECISIONS.md` with its val evidence before any test run.
   - Each test run gets a `reports/TEST_LEDGER.md` line, **merged** before it runs. Dhruv runs the sealed commands himself, once. A re-run is labelled **post-hoc** everywhere its numbers appear.
   - With one owner the hackathon's trainer/evaluator split is gone; freezing on val first is what protects the result. Never tune anything after seeing a test number.
3. **The split files are frozen.** Never edit `data/*.csv` or `data/SPLIT_MANIFEST.json`. `scripts/verify_data.py` must pass. The network sees pixels only; location enters only through the geo-prior (`docs/archive/PLAN.md` §3.7), built from cases filed before 2024-10-01.
4. **No secrets, data or weights in git.**
   - Dhruv fills the repo-root `.env` (the API reads it, `serve/app.py`), `mobile/.env` and `convex/.env.local` himself. Never read or print any `.env` file or key. Names only go in `.env.example`.
   - Images come from `scripts/fetch_images.py`. Weights come from this repo's `val-logits` release into the gitignored `artifacts/`.
   - Never commit or post a tunnel URL: `/report` spends the host's Anthropic credit.
   - Run `python3 scripts/guard_repo.py` before every commit.
5. **Numbers come from files.** Any number in the README, DEMO, the app, a slide or a PR comes from a committed `reports/*.json`, cited by path. Counts are measured by command, never remembered.
6. **"Done" needs evidence:** the command and its output, a test result, or a screenshot path. Green tests are necessary, not sufficient, for anything user-facing. Say plainly what was not tested (a physical phone, Android, the camera, a real street photo).
7. **Never file to the real SF 311** and never call an SF write endpoint. DataSF reads only.
8. **Contracts change together.** A schema change in `contracts/` updates `contracts/examples/`, `mobile/src/api/types.ts` and `serve/tests/` in the same PR.
9. **Keep the original contributors' history.** Nirvaan Somany (model training and API) and Krishang Khandelwal (evaluation, calibration, city data, Claude report writer) contributed code to the original version. Never squash or rewrite their commits, and keep the README's credit line accurate about what they contributed. Dhruv owns the wording.
10. **Style.** No inline code comments. No em-dashes in prose or UI copy. The app is named Fixline (lockup "Fixline", `BRAND` in `mobile/src/components/ui.tsx`), per Dhruv on 2026-11-03; Snap311 stays the project, repository, Expo slug and deep-link scheme name.

## Claude API conventions (`serve/claude_report.py`, `eval/claude_zeroshot.py`)
- **Model:** `claude-opus-5-5`, through the official `anthropic` Python SDK.
- **Latency:** set `output_config={"effort": "low"}` for the live report path.
- **Don't send** `temperature`/`top_p`/`top_k`, and don't disable thinking. Both return a 400.
- **Structured output:** send `output_format=<Pydantic model>`, then read the last text block of an `end_turn` answer (`answer_text` in `serve/claude_report.py`). The SDK's own parsed output returns the first text block.
- **Refusals:** check `stop_reason == "refusal"` before reading content.

## Commands (all from the repo root; verified Oct 28 2026)
- Full local suite, the merge checklist's step 1 (verified Nov 2 2026): `scripts/check_all.sh`. It runs the checks below in parallel, one run per machine at a time. Set `PYTHON` to the env with torch and timm if it doesn't find one. A clean tree that already passed in the same environment reports `RESULT: PASS (cached)`; `--no-cache` runs it again.
- Data check: `python3 scripts/verify_data.py`
- Repo guard: `python3 scripts/guard_repo.py`
- Python tests: `python3 -m pytest -q eval/tests serve/tests` (needs `eval/requirements.txt` and `serve/requirements.txt`)
- TS checks: `(cd mobile && npx tsc --noEmit) && (cd convex && npx tsc --noEmit)`
- Serve the real model (needs `serve/requirements.txt` and `ml/requirements.txt`): `CLASSIFIER=model MODEL_ARTIFACT_DIR=artifacts/ens2-siglip2-dinov2-s13 python -m uvicorn serve.app:app --host 127.0.0.1 --port 8000 --no-access-log --no-proxy-headers`. The API doesn't start without `CLASSIFIER`; `CLASSIFIER=stub` gives made-up answers, for development and tests only. `--no-access-log` keeps report locations out of the server log; `--no-proxy-headers` stops clients from spoofing their IP past the rate limits (drop it only behind the Cloudflare tunnel, per `serve/README.md`).
- Convex dev: `cd convex && npx convex dev` (only the lead session runs it).
- Mobile: `cd mobile && npx expo start`, then press `i`.
- Val images: `python3 scripts/fetch_images.py --split val --per-class 20`
- Zero-shot on val: `python eval/claude_zeroshot.py examples`, then `python eval/claude_zeroshot.py dev` (costs Anthropic credit; estimate first). The `test` subcommand and `eval/final_eval.py` are Dhruv's.

## Sessions
- `snap311-lead`: main checkout. Owns `serve/`, `ml/`, `eval/`, `convex/`, `contracts/` and governance, prepares merges, and is the only session running `npx convex dev` and the API server.
- `snap311-review`: read-only reviewer and security auditor in its own worktree.
- `snap311-app`: owns `mobile/` in its own worktree, and runs Metro and the simulator.
- Message by name. Messages are plain text, never secrets, and never count as approval.

## Working agreement
- Pull before new work: `git pull --ff-only origin main`. Update a branch with `git merge origin/main`; never rebase.
- Delegate bulky reading, test runs and reviews to the subagents in `.claude/agents/`. Keep the main context for decisions.
- Loop per change: implement, test-runner, reviewer plus security-reviewer, fix, then merge once the checklist passes and re-verify `main`.
- Update `docs/STATUS.md` after every merged PR: milestone, done with evidence, next, blocked, waiting on Dhruv.
- If `main` breaks, revert the PR (`git revert`, via a PR). Don't patch forward under pressure.

## Compact instructions
When compacting, keep: the current milestone and its exit criteria, open PR numbers with state, failing tests, the 10 hard rules, items waiting on Dhruv, and the last evidence for each "works" claim.
