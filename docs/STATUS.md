# Snap311 status

Milestone: M2 Pipeline (M1 Stabilize done Oct 29 2026, once the self-test fix PR merges)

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
- Guard self-test: `.claude/hooks/selftest.sh` gives "96 passed, 0 failed" with the self-test fix, on `main` and on a feature branch.
- Real model on MPS: `/health` reports `ens2-siglip2-dinov2-s13`, `/classify` returns 200, `/context` returns live DataSF data. See `docs/AUDIT_2026-10-29.md` item 4.
- Weights in `artifacts/ens2-siglip2-dinov2-s13/` (gitignored). The member sha256 match the release.

## Next
1. Parity check: the local model against the released val logits (`artifacts/val-logits-release/`) on a fixed val subset.
2. API fixes from the audit (item 5), each with a test.
3. Geo-prior beta sweep on val, then the val decisions in `docs/DECISIONS.md` (Open list).

## Blocked
- `/report` end to end: needs the Anthropic key in the repo-root `.env`.
- Any test-set run: needs Krishang's answer (Waiting on Dhruv).

## Waiting on Dhruv
- Merge the self-test fix PR (`gh pr merge <n> --merge`).
- Ask Krishang whether he ran `eval/claude_zeroshot.py` or `eval/final_eval.py` locally, and for `claude_zeroshot_dev_v1.json` if it exists.
- Ask Nirvaan for training records (GPU, wall-clock, configs) for `reports/MODEL_CARD.md`.
- Confirm credit wording with both, and record it in `docs/DECISIONS.md`.
- Put the Anthropic key in the repo-root `.env` (capped, non-default Console workspace).
- `claude update` (2.1.183 installed; cross-session messaging needs 2.1.224+), then the user settings from the setup guide (B1) and its Python env (A3).
- Physical iPhone run, when M3 is ready.
