# Decisions (dated, with evidence; model choices on val only)

## 2026-10-28
- **Continue in a new private repo, `dhruvsood12/snap311`.** Mirrored from `dhruvsood12/CalHacks` with every branch, the tag and the `val-logits` release. The old repo stays as it was at the end of the hackathon.
- **Land the hackathon work as one PR (#1) with merge commits.** All nine branches merge cleanly in dependency order, and merge commits keep Nirvaan's and Krishang's authorship.
- **Merge policy:** merge commits only (`gh pr merge <n> --merge`); branches `feat/`, `fix/`, `chore/`, `docs/`; update branches with `git merge origin/main`, never rebase.
- **Guardrails in code:** project deny rules and hooks (`.claude/`), plus `guard_repo.py` in CI. The sealed test commands are Dhruv's to run.

## 2026-11-01
- **Accept the served artifact `ens2-siglip2-dinov2-s13` (float32 on MPS) as reproducing training, with a documented deviation.**
  - The parity check (`eval/parity.py`, tolerances fixed before the first run, unchanged) fails 1 of 4 checks: the max ensemble probability difference is 0.02003 against 0.02 (`reports/parity_ens2-siglip2-dinov2-s13.json`). That report stays a FAIL.
  - Every top-1 and abstain decision on the 340 val images matches.
  - Ruled out: MPS, which agrees with CPU float32 to 1e-5 (`reports/parity_ens2-siglip2-dinov2-s13_vs-cpu-fp32.json`); Pillow and decoding, which give identical pixels from 9.3 to 13.0 (`reports/pixel_probe.json`); ensemble combination; checkpoint mismatch.
  - Part of the gap is training's bf16 (`reports/parity_ens2-siglip2-dinov2-s13_cpu_bf16.json`). The rest is training hardware that was never recorded.
  - Rerun `eval/parity.py` if the artifact, `ml/infer.py` or the serving device changes.
- **Keep geo-prior beta at 0: location does not enter the served prediction.**
  - Swept on val over 0, 0.25, 0.5, 0.75, 1.0 and 1.5 (`reports/geoprior_sweep_ens2-siglip2-dinov2-s13.json`).
  - `eval/calibrate.py` picks 0.5, but against beta 0 its macro-F1 gain is +0.0005 [-0.0047, +0.0064] and top-3 drops by 0.0054 [-0.0097, -0.0014] (`reports/geoprior_delta_ens2-siglip2-dinov2-s13.json`, paired cluster bootstrap, 603 groups). Larger beta is worse on every metric.
  - PLAN 3.7 keeps the prior only if it improves val macro-F1, and there is no measurable improvement. The served artifact and its calibration are unchanged.
  - The test run still reports the image model, which is the served model with beta 0. `PLAN.md` lines 15, 26 and 50 overstate location's role; fix them in the docs pass.

## Open (decide on val, before any test run)
- Final model: `ens2-siglip2-dinov2-s13` (served, macro-F1 0.7853 in `reports/val_metrics.json`) or the greedy 3-member ensemble (0.7876, `reports/val_greedy-dinov2-square-lpft-default-s13+siglip2-square-lpft-default-s13+probe-siglip2-portrait34.json`). The gap is inside the CI.
- Test-time flip augmentation: never tried on val.
- Claude zero-shot prompt: no dev run committed.
- Credit wording for Nirvaan Somany and Krishang Khandelwal: pending their reply.
