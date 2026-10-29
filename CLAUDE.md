# CLAUDE.md: rules for every Claude session in this repo

Snap311 started as a three-person Cal Hacks 13.0 project. Since the hackathon (Oct 25 2026) one owner, Dhruv, develops it with Claude. These rules keep the work honest and keep `main` working. They override convenience. If a rule blocks you, stop and ask Dhruv; don't work around it.

**Read first:** `PLAN.md` (goal, architecture, evaluation protocol), then `CONTRIBUTING.md`. The role briefs in `docs/roles/` describe the hackathon split and are kept for the record.

## Hard rules
1. **Never push to `main`.**
   - Work on a branch named `<area>/<topic>`: `a/` model and API (`ml/`, `serve/`), `b/` evaluation, Claude and city data (`eval/`, `reports/`, `serve/claude_report.py`, `serve/citydata.py`, `serve/prompts/`), `c/` app and live map (`mobile/`, `convex/`), `shared/` everything else.
   - Open a PR using the template. Dhruv merges. Claude never merges, never enables auto-merge and never force-pushes.
2. **The test set is sealed.**
   - Only `eval/final_eval.py` and `eval/claude_zeroshot.py` may read `data/test.csv` or `reports/claude_baseline_ids.csv`. The shared data tooling in `scripts/` is the one exception: it builds, audits and fetches the split. CI enforces this.
   - Every model, threshold, geo-prior and prompt decision is made on **val**, and committed with its val evidence before any test run.
   - Every test run gets a line in `reports/TEST_LEDGER.md`, **committed** before it runs. Test is run once per model family; a re-run is labelled **post-hoc** everywhere its numbers appear.
   - The hackathon separated trainer and evaluator. With one owner that separation is gone, so the freeze-before-test rule above is what protects the result. Never tune anything after seeing a test number.
3. **The split files are frozen.** Never edit `data/*.csv` or `data/SPLIT_MANIFEST.json` by hand. `scripts/verify_data.py` must pass.
   - The network sees pixels only, never metadata.
   - Location enters only through the geo-prior (PLAN §3.7), built from cases filed **before 2024-10-01**.
4. **No secrets, data or weights in git.**
   - Keys live in `.env` (gitignored), with names only in `.env.example`. Never paste a key into a doc, PR, commit or chat.
   - Images (`data/images/`) are fetched with `scripts/fetch_images.py`. Weights (`*.pt`, `*.onnx`, ...) live on this repo's GitHub releases.
   - Never commit or post a tunnel URL: `/report` spends the host's Anthropic credit.
   - Before committing, run: `python3 scripts/guard_repo.py`
5. **Numbers come from files.** Any metric in the README, the app, a slide or a PR description must be copied from a committed `reports/*.json` and cite it. Counts are measured by command, never remembered.
6. **"Done" needs evidence.**
   - A PR claiming something works includes how it was verified: the command and its output, a screenshot, or a curl transcript.
   - Tests passing or a build going green is necessary, but **not sufficient** for anything user-facing.
   - Say plainly what was not tested (for example a physical phone, the camera, Android).
7. **Never file to the real SF 311** and never call SF write endpoints. The app produces a report and a link; a human decides.
8. **Contracts change together.** A schema change in `contracts/` updates `contracts/examples/`, the TypeScript types in `mobile/src/api/types.ts` and the `serve/tests/` contract tests in the same PR.
9. **Credit the team.** Nirvaan Somany (model and API) and Krishang Khandelwal (evaluation, calibration, city data, Claude report writer) wrote much of this code during the hackathon. Keep their commit history (never squash or rewrite their commits) and keep the credit in the README.

## Claude API conventions (`serve/claude_report.py`, `eval/claude_zeroshot.py`)
- **Model:** `claude-opus-5-5`, through the official `anthropic` Python SDK.
- **Latency:** set `output_config={"effort": "low"}` for the live report path.
- **Don't send** `temperature`/`top_p`/`top_k`, and don't disable thinking. Both return a 400.
- **Structured output:** `client.messages.parse(..., output_format=<Pydantic model>)`.
- **Refusals:** check `stop_reason == "refusal"` before reading content.

## Working style
- No inline code comments. Docstrings where the existing code has them.
- Small PRs and small commits with clear messages. Pull `main` before starting new work: `git pull --rebase origin main`.
- Before a block of work, say what is about to happen and which files it touches.
- If `main` breaks, **revert the PR** (`git revert`, via a PR). Don't patch forward under pressure, and never rewrite history.
- Unsure whether something touches the test set? Stop and ask.
