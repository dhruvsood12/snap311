# Contributing: PR workflow and merge guardrails

## The loop
```bash
git checkout main && git pull --rebase origin main
git checkout -b b/geoprior-beta            # <area>/<topic>: a, b, c or shared (see CLAUDE.md rule 1)
python3 scripts/guard_repo.py              # secrets, test-set access, sizes, contracts
python3 scripts/verify_data.py             # leakage audit (must print 0 failure(s))
git add <specific files>                   # never `git add -A` blindly; check `git status` first
git diff --cached | grep -inE 'sk-ant-|api[_-]?key *=|secret *=|Bearer [A-Za-z0-9]' || echo "no secrets"
git commit -m "b: tune the geo-prior weight on val"
git push -u origin b/geoprior-beta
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
| **No direct pushes to `main`.** Everything goes through a PR, and Dhruv merges. | A PR is the record of what changed and how it was checked. |
| **CI must be green** (`guards`: data audit, guardrails, contract tests, syntax, `eval/` and `serve/` tests; `convex` and `mobile` type-checks). The app isn't run in CI, so app PRs attach a simulator or device recording. | Machines catch secrets, leakage and broken schemas. |
| **Squash merge by default.** Use a merge commit when a PR lands someone else's commits (for example the hackathon branches), so their authorship survives. Delete the branch after merging. | `main` stays one commit per change, and credit isn't erased. |
| **If `main` breaks:** revert the offending PR first, then debug. | A working `main` comes before the fix. |
| **Never:** force-push, rewrite `main` history, enable auto-merge, or merge with failing CI "just this once". | |

## Branch protection
GitHub enforces branch protection on private repositories only on paid plans. Until then the rules above hold by convention. When available (GitHub → Settings → Rules → Rulesets for `main`): require a pull request, require the `guards`, `convex` and `mobile` checks, block force pushes and deletions.

## Things that don't belong in git
| Thing | How |
|---|---|
| Images | `python3 scripts/fetch_images.py --split val --per-class 20` (sha1-verified). Test images only for the one ledgered test run. |
| Model weights | The `val-logits` release on this repo. For the served model, put `ens2-siglip2-dinov2-s13.member_0.pt` and `.member_1.pt` in `artifacts/ens2-siglip2-dinov2-s13/` as `member_0.pt` and `member_1.pt`, with `ens2-siglip2-dinov2-s13.model_meta.calibrated.json` as `model_meta.json`. Then set `CLASSIFIER=model` and `MODEL_ARTIFACT_DIR=artifacts/ens2-siglip2-dinov2-s13` in `.env`. |
| API keys | Your own key in the local `.env`. Never in chat, a PR or a commit. |
| Public URLs (API tunnel) | Never committed. Put the current one in `mobile/.env` only. |
