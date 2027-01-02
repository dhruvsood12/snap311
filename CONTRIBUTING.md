# Contributing

Fixline is Dhruv Sood's project. He directs it, and Claude Code sessions write most of the code. Bug reports and corrections to city information are welcome as [issues](https://github.com/dhruvsood12/snap311/issues). For anything larger than a small fix, open an issue first, so you don't spend time on something that can't be merged. For a security problem, follow [SECURITY.md](SECURITY.md).

## Set up and run the tests
Fork the repo first if you don't have write access. You need Python 3.12 and Node 22, the versions CI uses. From the repo root:
```bash
python3.12 -m venv .venv && source .venv/bin/activate
pip install uv==0.13.7
uv pip install -c serve/pinned/requirements.txt -r scripts/requirements.txt -r eval/requirements.txt -r serve/requirements.txt pytest
```
Then run what CI runs:
```bash
python scripts/guard_repo.py
python scripts/verify_data.py
python -m compileall -q scripts ml serve eval
python scripts/check_links.py
python -m pytest -q serve/tests
python -m pytest -q eval/tests
(cd mobile && npm ci && npx tsc --noEmit && npm test)
(cd convex && npm ci && npx tsc --noEmit && npm test)
```
- No test needs an API key, and no Python test may use the network. One that tries to connect off the machine fails.
- A few tests skip without the California boundary file (`scripts/fetch_boundaries.sh`, which needs a signed-in `gh`) or without the model weights (below).

## Rules that will trip you up
- **Never read the test set.** Only the two evaluation scripts may, and CI fails if other code names its files. Make every choice about the model, a threshold or a prompt on the validation split, and record it in [docs/DECISIONS.md](docs/DECISIONS.md) first.
- **Never edit the splits** in `data/`. They are frozen, and CI checks their hashes.
- **Numbers come from files.** Any number in a doc, the app or a PR is copied from a committed `reports/*.json` and cites it. Scripts write those files. Nobody edits them by hand.
- **Contracts change together.** A change to a schema in `contracts/` also updates `contracts/examples/`, `mobile/src/api/types.ts` and `serve/tests/`.
- **Never file to a real 311 service,** and never call a city endpoint that writes.
- **Style.** No comments inside code (docstrings are fine), and no em dashes in docs or in the app's text.
- **Links in docs must work.** `scripts/check_links.py` checks them, and a broken one fails CI.

## Opening a PR
```bash
git checkout main && git pull --ff-only origin main
git checkout -b fix/map-key-label
python3 scripts/guard_repo.py
git add <specific files>
git commit -m "fix: say what the map key means"
git push -u origin fix/map-key-label
gh pr create
```
Start the branch name with `feat/`, `fix/`, `chore/` or `docs/`, and keep to one concern per PR. The template asks for:
1. **What and why** in two lines.
2. **Evidence:** the exact commands run and their output (trimmed), and a screenshot or curl transcript for anything user-facing. "It works" alone isn't evidence.
3. **Numbers** that cite the `reports/*.json` file they come from.
4. **Test-set statement:** "This PR does not read test data", or the ledger line it adds.
5. **Not tested:** what wasn't verified (a physical phone, Android, the camera, a real street photo).

## Merge guardrails
| Rule | Why |
|---|---|
| **No direct pushes to `main`.** Everything goes through a PR. A Claude session merges its own PR once the merge checklist below passes; Dhruv is not asked per merge. | A PR is the record of what changed and how it was checked. |
| **CI must be green** (`guards`: data audit, guardrails, syntax, `eval/` and `serve/` tests; `convex` and `mobile`: type checks and tests). The app isn't run on a device in CI, so app PRs attach a simulator or device recording. | Machines catch secrets, leakage and broken schemas. |
| **The head contains the current `main`,** merged in last, when the PR merges. | Nothing tests `main` after a merge, so what merges has to be exactly what was tested. |
| **Merge commits only:** `gh pr merge <n> -R dhruvsood12/snap311 --merge --delete-branch --match-head-commit <tested sha>`, one PR per command. Never squash or rebase, and update a branch with `git merge origin/main`. | Every commit keeps its author, including the hackathon team's, and nothing is rewritten. |
| **If `main` breaks:** revert the offending PR first, then debug. | A working `main` comes before the fix. |
| **Never:** force-push, rewrite `main` history, enable auto-merge, or merge with failing CI "just this once". | |

## Merge checklist (every PR, before merging)
CI runs on pull requests, not on `main` after a merge ([docs/DECISIONS.md](docs/DECISIONS.md), 2026-12-23). So the head commit has to contain the current `main`, merged in last, and steps 1 to 3 have to have passed on that commit. If `main` moves before the PR merges, merge it in and start again from step 1.

1. **Full local suite** on the head commit:
   - `python3 scripts/verify_data.py`
   - `python3 scripts/guard_repo.py`
   - `python3 scripts/check_python_env.py`, which compares the installed Python packages with `serve/pinned/requirements.txt`. A package with another version fails, and so does a missing one that `serve/requirements.txt` needs. Any other missing one is only named
   - `.claude/hooks/selftest.sh`
   - `python3 -m pytest -q eval/tests serve/tests`, including the real-model tests when the artifact is present
   - `npx tsc --noEmit` in `mobile/` and `convex/`, plus `npm test` where `package.json` has one

   `scripts/check_all.sh` runs all of these in parallel and prints one PASS/FAIL table. How it behaves:
   - It waits for any other run on the same machine, because concurrent runs slow each other several times over.
   - It records the head SHA when it starts and reports whether the tree is clean. Only a clean-tree PASS counts for this step.
   - It always runs both tsc checks. They run alongside the slower selftest and pytest, so they add little time, and every PASS includes both of them. Before tsc it runs `npm ci --offline` when `node_modules/.package-lock.json` is missing or older than `package-lock.json`, so the packages have to be in the local npm cache.
   - From a worktree it falls back to the main checkout's `artifacts/` and `.venv/`. Otherwise, set `PYTHON` to an env with torch and timm. The table says when the real-model tests will skip.
   - On a clean tree whose exact contents already passed, it reuses that result instead of running again. The environment must match too: the Python interpreter and its package versions, the installed npm packages, Node, npm, jq and perl, the `MODEL_*`, `PYTHON*`, `CHECK_*`, `CLASSIFIER`, `TRUST_*` and `SNAP311_*` variables, and the model artifact files. A run where the real-model tests skipped is never reused. The output names the commit and time of the run that happened and ends in `RESULT: PASS (cached)`, which counts like a fresh PASS. `--no-cache` forces a run.
2. **Independent review** of the diff by a fresh agent: the `reviewer` subagent, plus `security-reviewer` for `serve/` or anything touching keys, network or uploads. Fix blockers and re-review.
3. **CI green** on that head commit.
4. **Merge.** Right before it, `git fetch origin main && git merge-base --is-ancestor origin/main <sha>` has to succeed: it fails if `main` has moved. Then `gh pr merge <n> -R dhruvsood12/snap311 --merge --delete-branch --match-head-commit <sha>`, one PR per command. Never delete a branch that another open PR is based on.
5. **Check that `main` is what you tested.** After `git fetch origin main`, `git rev-parse '<sha>^{tree}' 'origin/main^{tree}'` prints the same line twice. If it doesn't, run the suite on `main`, and revert via a PR if it breaks.

If something reaches `main` another way, as when Dhruv edits `CLAUDE.md` there (`65486d1`), start one CI run on `main` by hand: `gh workflow run ci.yml -R dhruvsood12/snap311 --ref main`.

Dhruv still decides model, calibration and test-set questions, Anthropic spend, and anything public or destructive. Those are asked, not merged around.

## Guardrails for Claude sessions
The deny rules in `.claude/settings.json` and the guards in `.claude/hooks/` enforce the sealed test set, secrets, no pushes to `main`, no history rewrites and the guard before each commit, for every Claude session in this checkout. They are a speed bump, not a seal: a script can still open any file, so `guard_repo.py` in CI and the committed ledger line remain the real checks. Changes to these files go through a PR and need Dhruv's explicit instruction. The full working rules are in [CLAUDE.md](CLAUDE.md).

## Branch protection
GitHub has protected `main` since January 2, 2027. A change needs a pull request and green `guards`, `convex` and `mobile` checks, and `main` can't be force-pushed or deleted. The Claude hooks and a local `.git/hooks/pre-push` that refuses pushes to `main` stay as they are. GitHub doesn't ask that a branch holds the current `main`, and the merge guard doesn't look for it either. So step 4 of the merge checklist is the only thing that stops a merge without it.

## Things that don't belong in git
| Thing | How |
|---|---|
| Images | `python3 scripts/fetch_images.py --split val --per-class 20` (sha1-verified). Test images only for the one ledgered test run. |
| Model weights | The `val-logits` release on this repo. For the served model, put `ens2-siglip2-dinov2-s13.member_0.pt` and `.member_1.pt` in `artifacts/ens2-siglip2-dinov2-s13/` as `member_0.pt` and `member_1.pt`, with `ens2-siglip2-dinov2-s13.model_meta.calibrated.json` as `model_meta.json`. Then set `CLASSIFIER=model` and `MODEL_ARTIFACT_DIR=artifacts/ens2-siglip2-dinov2-s13` in the repo-root `.env`. The commands are [below](#download-the-model-weights). |
| API keys | Your own key in the repo-root `.env` (the API reads it from there, `ENV_PATH` in `serve/app.py`). Never in chat, a PR or a commit. Use a key from a capped, non-default Console workspace. |
| Public URLs (API tunnel) | Never committed. Put the current one in `mobile/.env` only. |

### Download the model weights
From the repo root, with the GitHub command line tool, `gh`, signed in:
```bash
gh release download val-logits -R dhruvsood12/snap311 -D artifacts/ens2-siglip2-dinov2-s13 -p 'ens2-siglip2-dinov2-s13.member_*.pt' -p 'ens2-siglip2-dinov2-s13.model_meta.calibrated.json'
cd artifacts/ens2-siglip2-dinov2-s13
mv ens2-siglip2-dinov2-s13.member_0.pt member_0.pt
mv ens2-siglip2-dinov2-s13.member_1.pt member_1.pt
mv ens2-siglip2-dinov2-s13.model_meta.calibrated.json model_meta.json
cd ../..
```
The release's title, "Val logits for B", is older than its use. It also holds the served model.
