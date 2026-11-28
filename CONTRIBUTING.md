# Contributing: PR workflow and merge guardrails

## The loop
```bash
git checkout main && git pull --ff-only origin main
git checkout -b feat/geoprior-beta         # feat/, fix/, chore/ or docs/ (CLAUDE.md rule 1)
python3 scripts/guard_repo.py              # secrets, test-set access, sizes, contracts
python3 scripts/verify_data.py             # leakage audit (must print 0 failure(s))
git add <specific files>                   # never `git add -A` blindly; check `git status` first
git diff --cached | grep -inE 'sk-ant-|api[_-]?key *=|secret *=|Bearer [A-Za-z0-9]' || echo "no secrets"
git commit -m "b: tune the geo-prior weight on val"
git push -u origin feat/geoprior-beta
gh pr create --fill                          # then fill in the template
```

## What every PR must have (the template asks for each)
1. **What and why** in two lines.
2. **Evidence:** the exact commands run and their output (trimmed), and a screenshot or curl transcript for anything user-facing. "It works" alone isn't evidence.
3. **Numbers** cite the `reports/*.json` file they come from.
4. **Test-set statement:** "This PR does not read test data", or the TEST_LEDGER line it adds.
5. **Not tested:** what wasn't verified (a physical phone, Android, the camera, a real street photo).

## Merge guardrails
| Rule | Why |
|---|---|
| **No direct pushes to `main`.** Everything goes through a PR. Claude merges its own PR once the merge checklist below passes; Dhruv is not asked per merge. | A PR is the record of what changed and how it was checked. |
| **CI must be green** (`guards`: data audit, guardrails, contract tests, syntax, `eval/` and `serve/` tests; `convex` and `mobile` type-checks). The app isn't run in CI, so app PRs attach a simulator or device recording. | Machines catch secrets, leakage and broken schemas. |
| **Merge commits only:** `gh pr merge <n> -R dhruvsood12/snap311 --merge --delete-branch --match-head-commit <tested sha>`, one PR per command. Never squash or rebase, and update a branch with `git merge origin/main`. | Every commit keeps its author, including the hackathon team's, and nothing is rewritten. |
| **If `main` breaks:** revert the offending PR first, then debug. | A working `main` comes before the fix. |
| **Never:** force-push, rewrite `main` history, enable auto-merge, or merge with failing CI "just this once". | |

## Merge checklist (every PR, before merging)
1. **Full local suite** on the head commit:
   - `python3 scripts/verify_data.py`
   - `python3 scripts/guard_repo.py`
   - `.claude/hooks/selftest.sh`
   - `python3 -m pytest -q eval/tests serve/tests`, including the real-model tests when the artifact is present
   - `npx tsc --noEmit` in `mobile/` and `convex/` when they or `contracts/` changed

   `scripts/check_all.sh` runs all of these in parallel and prints one PASS/FAIL table. How it behaves:
   - It waits for any other run on the same machine, because concurrent runs slow each other several times over.
   - It records the head SHA when it starts and reports whether the tree is clean. Only a clean-tree PASS counts for this step.
   - It runs the tsc checks in three cases: `mobile/`, `convex/` or `contracts/` differ from `origin/main` (committed or not; `CHECK_BASE` changes the base), you're on `main` or at the base commit itself (a detached re-verify), or you pass `--all`. Before tsc it runs `npm ci` when `node_modules/.package-lock.json` is missing or older than `package-lock.json`.
   - From a worktree it falls back to the main checkout's `artifacts/` and `.venv/`. Otherwise, set `PYTHON` to an env with torch and timm. The table says when the real-model tests will skip.
   - On a clean tree whose exact contents already passed, it reuses that result instead of running again. The environment must match too: the Python interpreter and its package versions, the installed npm packages, Node, npm, jq and perl, the `MODEL_*`, `PYTHON*`, `CHECK_*`, `CLASSIFIER`, `TRUST_*` and `SNAP311_*` variables, the model artifact files, and the checks that ran. A run where the real-model tests skipped is never reused. The output names the commit and time of the run that happened and ends in `RESULT: PASS (cached)`, which counts like a fresh PASS. `--no-cache` forces a run. This makes step 5 instant when the PR was up to date with `main`, because the merge commit then has the head's tree.
2. **Independent review** of the diff by a fresh agent: the `reviewer` subagent, plus `security-reviewer` for `serve/` or anything touching keys, network or uploads. Fix blockers and re-review.
3. **CI green** on that head commit.
4. **Merge** with `gh pr merge <n> -R dhruvsood12/snap311 --merge --delete-branch --match-head-commit <sha>`, one PR per command. Never delete a branch that another open PR is based on.
5. **Re-run the suite on `main`.** If it breaks, revert via a PR.

Dhruv still decides model, calibration and test-set questions, Anthropic spend, and anything public or destructive. Those are asked, not merged around.

## Guardrails
`.claude/settings.json` deny rules and the `.claude/hooks/` guards enforce the sealed test set, secrets, no pushes to `main`, no history rewrites and the guard before each commit for every Claude session in this checkout. They are a speed bump, not a seal: a script can still open any file, so `guard_repo.py` in CI and the committed ledger line remain the real checks. Changes to these files go through a PR and need Dhruv's explicit instruction.

## Branch protection
GitHub enforces branch protection on private repositories only on paid plans (GitHub Pro is free with the Student Developer Pack). Until then the rules above hold by convention, the Claude hooks, and a local `.git/hooks/pre-push` that refuses pushes to `main`. When available (GitHub → Settings → Rules → Rulesets for `main`): require a pull request, require the `guards`, `convex` and `mobile` checks, block force pushes and deletions.

## Things that don't belong in git
| Thing | How |
|---|---|
| Images | `python3 scripts/fetch_images.py --split val --per-class 20` (sha1-verified). Test images only for the one ledgered test run. |
| Model weights | The `val-logits` release on this repo. For the served model, put `ens2-siglip2-dinov2-s13.member_0.pt` and `.member_1.pt` in `artifacts/ens2-siglip2-dinov2-s13/` as `member_0.pt` and `member_1.pt`, with `ens2-siglip2-dinov2-s13.model_meta.calibrated.json` as `model_meta.json`. Then set `CLASSIFIER=model` and `MODEL_ARTIFACT_DIR=artifacts/ens2-siglip2-dinov2-s13` in the repo-root `.env`. |
| API keys | Your own key in the repo-root `.env` (the API reads it from there, `serve/app.py:29`). Never in chat, a PR or a commit. Use a key from a capped, non-default Console workspace. |
| Public URLs (API tunnel) | Never committed. Put the current one in `mobile/.env` only. |
