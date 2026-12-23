# eval/

The code that measures the model and the report writer. It has three jobs: score the image model, compare it with Claude, and evaluate the report writers, one for San Francisco and one for other cities. Most scripts write their result to [reports/](../reports/README.md).

## Who may read the test set
Only two scripts here may: `final_eval.py`, and `claude_zeroshot.py` in its `test` mode. [CI fails](../scripts/guard_repo.py) if any other code outside the shared data tools in `scripts/` names the test files. Both scripts refuse to run on the test set without a row in the [test ledger](../reports/TEST_LEDGER.md), and they won't replace the first result. The one planned test run was on December 2, 2026. Everything else in this folder uses training or validation photos, or none.

## The scripts
**Score the image model, on validation photos**
| Script | What it does |
|---|---|
| `metrics.py` | The metrics the other scripts share: accuracy, F1, calibration, coverage and confidence intervals |
| `val_report.py` | Scores each training run, and averages of runs |
| `calibrate.py` | Sets the final model's temperature and its "I'm not sure" threshold |
| `paired.py` | Compares two models on the same resampled photos |
| `ensemble_delta.py` | Compares other combinations of models with the one that is served |
| `tta_delta.py` | Tests whether also scoring the mirrored photo helps |
| `geo.py`, `geoprior_delta.py` | Test whether location should change the model's answer. In the served model that setting is 0 |
| `label_audit.py` | Records a by-eye check of 170 of the residents' labels |
| `parity.py`, `run_parity_diagnostics.sh` | Compare the served model's answers with the ones saved when it was trained |
| `pixel_probe.py` | Checks whether different Pillow versions give the model the same pixels |

**The one test run**
| Script | What it does |
|---|---|
| `preflight_final.py` | Rehearses the test run on validation photos, so that a fault shows up before it |
| `claude_zeroshot.py` | Asks Claude for the category. `dev` uses validation photos, and `test` uses the test photos |
| `final_eval.py` | Scores the model, the simple baseline and Claude on the test photos |
| `readme_charts.py` | Draws the charts in the README and the overview from `reports/final_eval.json` |

**The report writer for other cities, on validation photos**
| Script | What it does |
|---|---|
| `select_subset_b.py`, `select_subset_run2.py` | Draw the photos for run 1 and run 2, each with a fixed seed |
| `city_report_eval.py` | Runs the evaluation. By default it prints the estimated cost and calls nothing. It calls Claude only with `--live` and an approved amount |

**The San Francisco report writer, on validation photos.** It hasn't run yet. A person marks the photos first, and it runs once ([the rules](../docs/DECISIONS.md#2026-12-23)).
| Script | What it does |
|---|---|
| `mark_photos.py` | Opens a page where a person says whether they can see a problem in each photo, before any report is written |
| `sf_report_eval.py` | Runs the evaluation. By default it prints the estimated cost and calls nothing. `--smoke` is for one trial report. Both call Claude only with `--live` and an approved amount |
| `sf_report_checks.py` | The rules about words that `sf_report_eval.py` applies: web addresses, phone numbers, agencies, languages |
| `read_sf_answers.py` | Opens a page where a person reads every answer after the run and judges it. `--verdict` prints the final verdict from the files and opens nothing |

**City data**
| Script | What it does |
|---|---|
| `city_context_window.py` | Measures how often a new San Francisco report repeats an open one, in a second time window |

`fixtures/` holds the fixed places and city data that `sf_report_eval.py` gives the writer. `prompts/` holds the prompt and the list of example photos for `claude_zeroshot.py`.

## Run the tests
From the repo root, after the [setup](../CONTRIBUTING.md#set-up-and-run-the-tests):
```bash
python -m pytest -q eval/tests
```
They need no API key, and they can't use the network.

Some docstrings still use the hackathon's shorthand: A trained the model, and B evaluated it ([B's original brief](../docs/archive/roles/B-eval-claude.md)).
