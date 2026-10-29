## What and why
<!-- 2 lines. -->

## Area
- [ ] a: model and API (`ml/`, `serve/`)
- [ ] b: evaluation, Claude and city data (`eval/`, `reports/`, `serve/claude_report.py`, `serve/citydata.py`, `serve/prompts/`)
- [ ] c: app and live map (`mobile/`, `convex/`)
- [ ] shared: `contracts/`, `data/`, `scripts/`, `docs/`, `PLAN.md`, `CLAUDE.md`, `CONTRIBUTING.md`, `.github/`

## Evidence it works
<!-- Exact commands + trimmed output. Screenshot / curl transcript for anything user-facing.
     "Tests pass" is necessary, not sufficient. -->

## Not tested
<!-- What wasn't verified: physical phone, Android, camera, real street photo, ... -->

## Numbers
<!-- Every metric cites its reports/*.json file. None typed from memory. -->

## Test-set statement
- [ ] This PR does not read test data
- [ ] This PR reads test data. The TEST_LEDGER line was committed before the run, and every choice it tests was frozen on val first.

## Checklist
- [ ] `python3 scripts/guard_repo.py` passes locally
- [ ] `python3 scripts/verify_data.py` passes locally
- [ ] No secrets, images, weights, tunnel URLs or `.env` files in the diff
- [ ] Contract changes (if any) also update `contracts/examples/`, `mobile/src/api/types.ts` and `serve/tests/`
