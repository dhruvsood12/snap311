# Decisions (dated, with evidence; model choices on val only)

## 2026-10-28
- **Continue in a new private repo, `dhruvsood12/snap311`.** Mirrored from `dhruvsood12/CalHacks` with every branch, the tag and the `val-logits` release. The old repo stays as it was at the end of the hackathon.
- **Land the hackathon work as one PR (#1) with merge commits.** All nine branches merge cleanly in dependency order, and merge commits keep Nirvaan's and Krishang's authorship.
- **Merge policy:** merge commits only (`gh pr merge <n> --merge`); branches `feat/`, `fix/`, `chore/`, `docs/`; update branches with `git merge origin/main`, never rebase.
- **Guardrails in code:** project deny rules and hooks (`.claude/`), plus `guard_repo.py` in CI. The sealed test commands are Dhruv's to run.

## Open (decide on val, before any test run)
- Parity of the served artifact (`reports/parity_ens2-siglip2-dinov2-s13.json`): it failed the pre-set 0.02 ensemble-probability tolerance by 0.00003, while every top-1 and abstain decision on the 340 val images matched. Investigated: not MPS, not Pillow or decoding, not ensemble combination, not a checkpoint mismatch. Part of the gap is training's bf16; the rest is unrecorded training hardware (`docs/STATUS.md`). Accept, or not; the tolerance stays as set.
- Final model: `ens2-siglip2-dinov2-s13` (served, macro-F1 0.7853 in `reports/val_metrics.json`) or the greedy 3-member ensemble (0.7876, `reports/val_greedy-dinov2-square-lpft-default-s13+siglip2-square-lpft-default-s13+probe-siglip2-portrait34.json`). The gap is inside the CI.
- Geo-prior beta: untuned (`reports/val_metrics.json` has beta 0 and an empty sweep).
- Test-time flip augmentation: never tried on val.
- Claude zero-shot prompt: no dev run committed.
- Credit wording for Nirvaan Somany and Krishang Khandelwal: pending their reply.
