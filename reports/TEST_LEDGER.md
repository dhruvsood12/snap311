# Test-set ledger

Append a line **before** any run that reads `data/test.csv` or `reports/claude_baseline_ids.csv`. Never delete lines.
A second run on the same model family is **post-hoc**; label its numbers that way everywhere.

| When (PT) | Who | Script | Git SHA | Artifact / prompt | Reason | Pre-registered? |
|---|---|---|---|---|---|---|
| 2026-11-30 16:23 | Dhruv | eval/claude_zeroshot.py | 3ae2c07 | zeroshot_v1.txt sha 9a2802fa n=20 | Claude zero-shot baseline, 20 pre-registered test ids (cost check) | yes |
| 2026-11-30 16:23 | Dhruv | eval/claude_zeroshot.py | 3ae2c07 | zeroshot_v1.txt sha 9a2802fa n=1020 | Claude zero-shot baseline, 1020 pre-registered test ids | yes |
| 2026-11-30 16:23 | Dhruv | eval/final_eval.py | 3ae2c07 | ens2-siglip2-dinov2-s13, probe siglip2-square | final test evaluation, path B (with the Claude baseline) | yes |
