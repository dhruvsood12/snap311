# Snap311 status

Milestone: M1 Stabilize (updated Oct 28 2026)

## Done (with evidence)
- New private repo `dhruvsood12/snap311` with all 15 branches, full history and the `val-logits` release (21 assets). Old repo `dhruvsood12/CalHacks` untouched.
- #1 lands all nine hackathon branches with merge commits. CI green on #1 (`guards`, `convex`, `mobile`). Locally on its tree: `verify_data.py` 0 failures, `guard_repo.py` 0 failures, `pytest eval/tests` 28 passed, `pytest serve/tests` 12 passed, both `npx tsc --noEmit` exit 0.
- Real model on MPS: `/health` reports `ens2-siglip2-dinov2-s13`, `/classify` returns 200, `/context` returns live DataSF data. See `docs/AUDIT_2026-10-29.md` item 4.
- Weights in `artifacts/ens2-siglip2-dinov2-s13/` (gitignored); member sha256 match the release.
- Claude Code guardrails (this PR): `.claude/hooks/selftest.sh` gives "95 passed, 0 failed". Two more cases checked by hand were both denied: a push from a checked-out `main`, and a commit that fails `guard_repo.py`. `guard_repo.py` allowlists `.claude/hooks/`.

## Next
1. Merge #2 (one-owner rules), then this guardrails PR, then #1 (merge commit).
2. Parity check: the local model against the released val logits on a fixed val subset.
3. API fixes from the audit (item 5), each with a test.
4. Geo-prior beta sweep on val, then the val decisions in `docs/DECISIONS.md` (Open list).

## Blocked
- `/report` end to end: needs the Anthropic key in the repo-root `.env`.
- Any test-set run: needs Krishang's answer (Waiting on Dhruv).

## Waiting on Dhruv
- Merge #2, the guardrails PR and #1 (`gh pr merge <n> --merge`).
- Ask Krishang whether he ran `eval/claude_zeroshot.py` or `eval/final_eval.py` locally, and for `claude_zeroshot_dev_v1.json` if it exists.
- Ask Nirvaan for training records (GPU, wall-clock, configs) for `reports/MODEL_CARD.md`.
- Confirm credit wording with both, and record it in `docs/DECISIONS.md`.
- Put the Anthropic key in the repo-root `.env` (capped, non-default Console workspace).
- `claude update` (2.1.183 installed; cross-session messaging needs 2.1.224+), then the user settings from the setup guide (B1).
- Physical iPhone run, when M3 is ready.
