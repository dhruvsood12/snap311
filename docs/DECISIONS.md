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
- Final model: compared on val with the served ens2, paired (`reports/ensemble_delta_ens2-siglip2-dinov2-s13.json`, 603 groups).
  - Greedy three-member (ens2 plus a frozen SigLIP 2 3:4 probe): macro-F1 +0.0022 [-0.0031, +0.0075], top-3 +0.0087 [+0.0041, +0.0132], AURC -0.0051 [-0.0094, -0.0015], coverage at the 0.90 abstain rule 66.1% against 67.2%.
  - Four-member (s13 and s21 of both backbones): macro-F1 +0.0018 [-0.0030, +0.0067], top-3 +0.0049 [+0.0006, +0.0088], AURC -0.0030 [-0.0058, +0.0003], coverage 69.0%.
  - Neither improves macro-F1 measurably, and both were selected on this val. Neither is servable from the release: there are no s21 weights, and no head for the SigLIP 2 3:4 probe.
  - Recommendation: keep ens2. Ask Nirvaan for the missing pieces only if top-3 matters enough to serve a third or fourth model.
- Test-time flip augmentation: run on all 4,252 val images on MPS, plain and mirrored, paired (`reports/tta_delta_ens2-siglip2-dinov2-s13.json`).
  - Flip against plain: macro-F1 -0.0001 [-0.0032, +0.0032], top-1 +0.0000 [-0.0032, +0.0033], top-3 +0.0012 [-0.0015, +0.0036], AURC -0.0009 [-0.0022, +0.0003]; coverage at the 0.90 abstain rule 67.5% against 67.1%.
  - Every CI includes zero, and flip doubles inference per image. PLAN 3.4 keeps it only if val improves.
  - Recommendation: leave it off (`tta_hflip` unset, as served).
- Claude zero-shot prompt: no dev run committed.
- Credit wording for Nirvaan Somany and Krishang Khandelwal: pending their reply.
