# reports/

The model's and the report writer's results. Every number about them in the README, the docs or the app comes from a file here. Scripts write the JSON files, and nobody edits them by hand. "Val" is the validation split, the photos every choice was made on.

## The results
| File | What it holds | Written by |
|---|---|---|
| `MODEL_CARD.md` | What the model is, how it was trained, its results and its limits | By hand, with numbers from the files below |
| `final_eval.json`, `confusion_matrix.png` | The one test-set evaluation, December 2, 2026 | `eval/final_eval.py` |
| `claude_baseline.json`, `claude_baseline_predictions.csv` | Claude Opus 5.5 on 1,020 of the test photos | `eval/claude_zeroshot.py` |
| `claude_baseline_first20.json`, `claude_baseline_predictions_first20.csv` | The 20-photo cost check before it | `eval/claude_zeroshot.py` |
| `city_report_eval.json`, `city_report_eval.records.jsonl` | Run 1 of the report writer for other cities, and every answer. It failed | `eval/city_report_eval.py` |
| `city_report_eval_run2.json`, `city_report_eval_run2.records.jsonl` | Run 2, and every answer. [The result isn't final](../docs/DECISIONS.md#2026-12-23) | `eval/city_report_eval.py` |
| `TEST_LEDGER.md` | Every run on the test set, written down before it ran | By hand, before the run |

## Lists of photos, fixed in advance
| File | What it holds | Written by |
|---|---|---|
| `claude_baseline_ids.csv` | The 1,020 test photos for the Claude comparison, 60 for each category. Only the two evaluation scripts may read it | `scripts/make_baseline_subset.py` |
| `claude_prompt_dev_ids.csv` | 340 val photos for developing prompts, 20 for each category | `scripts/make_baseline_subset.py` |
| `claude_prompt_dev_ids_b119.csv` | The 119 of those used in run 1 | `eval/select_subset_b.py` |
| `claude_prompt_dev_ids_run2.csv` | The 119 others used in run 2 | `eval/select_subset_run2.py` |

## How the model was chosen, on val
| File | What it holds | Written by |
|---|---|---|
| `probe_bakeoff.json` | Simple classifiers on unchanged networks | `ml/probe.py` |
| `val_<run>.json`, `val_<run>_confusion.png` | One pair for each run: `probe-` is a simple classifier, `ens-` an average of runs, `greedy-` an average picked step by step, and the rest are single fine-tuned networks | `eval/val_report.py` |
| `val_metrics.json` | The final model's temperature, threshold and scores | `eval/calibrate.py` |
| `ensemble_delta_<model>.json` | Other combinations against the served one | `eval/ensemble_delta.py` |
| `geoprior_sweep_<model>.json`, `geoprior_delta_<model>.json` | Whether location helps. It gave no measurable gain | `eval/calibrate.py`, `eval/geoprior_delta.py` |
| `tta_delta_<model>.json` | Whether also scoring the mirrored photo helps. It didn't measurably | `eval/tta_delta.py` |
| `probe_vitl_gate.json` | Whether a larger network was worth fine-tuning. Neither candidate passed | `ml/vitl_gate.py` |
| `claude_zeroshot_dev.json`, `claude_zeroshot_dev_predictions.csv` | Claude Opus 5.5 on the 340 val photos | `eval/claude_zeroshot.py` |

## Checks
| File | What it holds | Written by |
|---|---|---|
| `label_audit.json` | A by-eye check of 170 val labels | `eval/label_audit.py` |
| `parity_<model>.json`, and four more ending `_bf16`, `_cpu`, `_cpu_bf16` and `_vs-cpu-fp32` | The served model against the answers saved in training, on different hardware and precision. As served, one of the four checks fails by a small margin, and that was [accepted](../docs/DECISIONS.md#2026-11-01) | `eval/parity.py` |
| `pixel_probe.json` | The model's input pixels under different Pillow versions. They are identical | `eval/pixel_probe.py` |
| `test_preflight.json` | The rehearsal of the test run on val | `eval/preflight_final.py` |
| `city_context_stats_2025-11-01.json` | How often a new San Francisco report repeats an open one, in a second time window | `eval/city_context_window.py` |

`<model>` is `ens2-siglip2-dinov2-s13`, the model the API serves.
