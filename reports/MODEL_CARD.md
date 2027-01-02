# Model card: Snap311 street-problem classifier

*Every number below is copied from a committed file (`reports/*.json`, `data/SPLIT_MANIFEST.json`, `docs/evidence/*.json`, `contracts/categories.json`) or from code, and cites its path. The test numbers in §4.1 and §4.2 were filled from `reports/final_eval.json` after the one test run (2026-12-02); nothing is typed from memory.*

## 1. What it is
A 17-way (`contracts/categories.json: classes`) image classifier that maps a resident's photo of a street problem to the SF 311 category (and so the agency) it is usually filed under, with a calibrated probability and an explicit **abstain** decision. Location does not enter the prediction: the network sees pixels only, and the geo-prior (PLAN §3.7) was tested on val and left off (β = 0). Claude writes the report text and, each time it does, gives a second opinion on the category, whether the model was sure or not.

- **Model version:** `ens2-siglip2-dinov2-s13` ← `reports/val_metrics.json: model_version`, confirmed by `reports/final_eval.json: model_version`
- **Members / backbones:** a 2-member ensemble, softmax probabilities averaged ← `reports/val_metrics.json: members[]`: `siglip2-square-lpft-default-s13` (SigLIP 2 ViT-B/16 @ 384, `vit_base_patch16_siglip_384.v2_webli`) and `dinov2-square-lpft-default-s13` (DINOv2 ViT-B/14 @ 378, `vit_base_patch14_dinov2.lvd142m`). Kept on val (`docs/DECISIONS.md`, 2026-11-02). Single fine-tuned runs and the alternative recipe score lower (`reports/val_<run>.json`). The two larger ensembles tried on val (`greedy3`, which adds a frozen probe, and `four_member`, which adds the seed-21 runs) are not measurably better on macro-F1 (`reports/ensemble_delta_ens2-siglip2-dinov2-s13.json: candidates`), and neither is servable from the released artifacts (`docs/DECISIONS.md`, 2026-11-02).
- **Inputs:** RGB pixels, resized to cover the input then centre-cropped (never padded or squashed); crop mode chosen on val per backbone (square for both members) ← `reports/probe_bakeoff.json: chosen_crop_mode`
- **Outputs:** 17 calibrated probabilities (temperature **0.866** ← `reports/val_metrics.json: temperature`), top-3, `abstain = max_prob < 0.777` ← `reports/val_metrics.json: abstain_rule.threshold`

### Intended use
- **For:** suggesting one of the 17 categories for a street photo in San Francisco, with a person confirming.
- **Not for:** any decision about a person, or enforcement.
- **Outside San Francisco:** Fixline runs the model there too, but its accuracy there is unmeasured.
- **The photos' licence,** in the words of [DATA_SOURCES.md](../docs/DATA_SOURCES.md#training-photos-for-fixlines-model): "The dataset is PDDL. Whether the PDDL also covers the photos residents attached to cases, which the dataset only links to, is UNVERIFIED and is a question for the lawyer's review."

## 2. Data
- **Source:** DataSF 311 Cases (`vw6y-z8j6`), mobile-app reports with a direct photo, filed 2024-10-01 → 2026-10-01, 17 classes × 1,800 scraped → 29,571 after the leakage purge (`data/SPLIT_MANIFEST.json: input_rows, dropped`).
- **Splits:** train / val / test = 20,947 / 4,252 / 4,372 (`data/SPLIT_MANIFEST.json: counts`). Stratified group 7-fold over geohash-7 cells (~150 m blocks), cells sharing an address merged; fold 0 = test, fold 1 = val.
- **Leakage controls (PLAN §4):** sha1 exact dedupe; dHash ≤ 6-bit near-duplicate purge across splits (137 dropped); 50 m same-class buffer (892 dropped); ≤ 3 photos per address per class; split files frozen by sha256 and audited in CI by `scripts/verify_data.py`. Training code cannot read test (`ml/data.py: read_split`). Test was run once, on 2026-12-02, after its ledger lines were committed (`reports/TEST_LEDGER.md`, `docs/DECISIONS.md` 2026-11-02; `reports/final_eval.json: when, post_hoc`). Any later test run is post-hoc and labelled so.
- **Labels are crowd labels.** Residents chose the category, so some are wrong or ambiguous. **Label audit** (`reports/label_audit.json`, 10 val photos per class, 170 total, one look each, with Claude viewing the contact sheets: `auditor`, `protocol`): the crowd label is clearly right for **68.8%** (`overall.label_correct_rate`), right or defensible for **83.5%** (`overall.label_defensible_rate`), clearly another category for **2.9%** (`overall.clearly_wrong_rate`), and **13.5%** were too poor to judge (`overall.unclear`, 23/170). A classifier scored against these labels can't be expected to beat roughly the defensible rate (`overall.ceiling_note`; a judgment, not a measurement). The hardest classes are the ones where residents disagree with SF's own definitions: curb ramp vs sidewalk vs vent cover (`per_class.curb_ramp_defect`: 1/10 clearly right), and public trash cans, often read as garbage instead (`per_class.litter_receptacle`: 3/10).
- **Class balance:** balanced by construction; real volume is heavily skewed (garbage 52.5%: `contracts/categories.json: real_prior`). We therefore also report **prior-weighted top-1**.

## 3. Training recipe (from A)
LP-FT as coded in `ml/train.py`: the head is initialised from the frozen linear probe, then all layers are unfrozen. Both members use the `default` recipe (`RECIPES`: top LR 5e-5, head LR 1e-3, layer decay 0.75, label smoothing 0.1), with AdamW weight decay 0.05, gradient clip 1.0 and bf16 on CUDA. The `ml/train.py` defaults are 10 epochs and batch 64, but the pod launcher reads both from the environment and retries at batch 32 with 2-step accumulation after any failure, which it labels "likely OOM" (`ml/pod/run_parallel.sh`), so the epochs and batch each member actually used were not recorded. The `alt` recipe scored lower on val (`reports/val_*alt-s7.json`).

Per-run configs, GPU and wall-clock were not committed, and the machine they were trained on is gone, so they are not recorded here. Training now writes library versions into each run's `config.json`.

## 4. Evaluation protocol
All model decisions (crop mode, recipe, ensemble members, TTA, temperature, abstain threshold, geo-prior β) were made on **val**. The Claude zero-shot prompt was frozen on val after the 340-image dev run, before any test run (`eval/prompts/zeroshot_v1.txt` with its examples; `prompt_sha256` `9a2802fa` hashes the rendered prompt plus the examples file; `docs/DECISIONS.md`, 2026-11-03). Test is evaluated once by `eval/final_eval.py`, after every choice is frozen; 95% CIs are a **cluster bootstrap over map-block groups** (1,000 resamples), which is what makes them honest for spatially clustered photos. Before that, the served artifact was checked against its training-time val logits on 340 val images (`n_val_images`): it matched every top-1 and abstain decision but missed one pre-set tolerance by 0.00003, a deviation accepted and documented (`reports/parity_ens2-siglip2-dinov2-s13.json`, `docs/DECISIONS.md` 2026-11-01). Just before predicting test, `final_eval.py` repeated the check on 64 val images: maximum probability difference 1.7e-7 (`reports/final_eval.json: parity_check`).

### 4.1 Headline (test, n = 4,372) ← `reports/final_eval.json` (β = 0, so `headline` is `without_geo_prior`)
| Metric | Value [95% CI] | JSON path |
|---|---|---|
| Top-1 | **78.0%** [76.3, 79.3] | `without_geo_prior.top1`, `without_geo_prior.ci95.top1` |
| Top-3 | 91.8% | `without_geo_prior.top3` |
| Macro-F1 | **77.8** [76.1, 78.8] | `without_geo_prior.macro_f1`, `.ci95.macro_f1` |
| Prior-weighted top-1 | 75.1% | `without_geo_prior.prior_weighted_top1` |
| ECE (15 bins, after temperature) | 2.6% (uncalibrated 3.9%) | `without_geo_prior.ece` (uncalibrated: `.ece_uncalibrated`) |
| AURC (lower is better) | 0.086 [0.076, 0.097] | `without_geo_prior.aurc`, `.ci95.aurc` |
| Coverage at the abstain threshold (0.777) | 68.6% [66.4, 70.4] | `without_geo_prior.selective.coverage`, `.ci95.coverage` |
| Selective accuracy when it answers | 89.5% (lower-95% bound 88.5%) | `without_geo_prior.selective.selective_accuracy`, `.selective_accuracy_lower95` |

The threshold was set on val so that the lower-95% bound on selective accuracy was at least 0.90 (§4.3). On test the point estimate is 89.5% and the lower bound 88.5% (`reports/final_eval.json: without_geo_prior.selective`), so that val target did not fully carry over to test.

Confusion matrix: `reports/confusion_matrix.png`. Most confused pairs (true → predicted, count, share of the true class) ← `final_eval.json: top_confusions`: `curb_ramp_defect` → `sidewalk_defect` (47, 18.3%); `litter_receptacle` → `garbage_debris` (44, 17.1%); `abandoned_vehicle` → `blocking_driveway` (36, 14.0%); `sidewalk_defect` → `curb_ramp_defect` (35, 13.6%); `sidewalk_defect` → `sewer_vent_cover` (29, 11.3%). All but the third involve the classes the label audit found hardest for residents: curb ramp, sidewalk and vent cover, and public trash cans read as garbage (§2).

### 4.2 Baselines on the same pre-registered 1,020-image test subset ← `final_eval.json: subset_1020`
| System | Top-1 [95% CI] | Macro-F1 [95% CI] | JSON path |
|---|---|---|---|
| Chance | 5.9% | – | `subset_1020.chance_top1` |
| Best ViT-B frozen linear probe (bake-off, `siglip2-square`) | 72.8% [70.1, 76.1] | 72.6 [69.4, 75.5] | `subset_1020.best_frozen_probe` |
| Claude zero-shot (definitions + 2 train examples/class, prompt frozen on val) | 71.0% [68.2, 74.1] | 70.0 [66.6, 73.5] | `subset_1020.claude_zeroshot`, `reports/claude_baseline.json` |
| **Fine-tuned model** | **79.8%** [77.0, 82.4] | **79.7** [77.0, 81.8] | `subset_1020.model` |
| Cascade (model; Claude when it abstains) | 78.4% [76.0, 81.1] | 78.3 [75.5, 80.6] | `subset_1020.cascade_model_then_claude_on_abstain` |

Claude answered all 1,020 photos (`claude_baseline.json: n_no_answer` 0). The cascade sends the 30.9% of photos where the model abstains to Claude (`cascade_model_then_claude_on_abstain.claude_used_rate`) and on this subset its point estimates are below the model alone (top-1 78.4% vs 79.8%). These intervals are each system's own; the paired difference between two systems isn't in the file and isn't claimed here.

Claude ran with one prompt at `effort: low`, with the example photos at 448 px (`eval/claude_zeroshot.py`), and the prompt wasn't tuned (`docs/DECISIONS.md`, 2026-11-03), so a stronger setup may score higher.

### 4.3 Calibration and abstention (val, n = 4,252) ← `reports/val_metrics.json`
Val macro-F1 **78.5** [77.0, 79.9] (`macro_f1`, `ci95.macro_f1`), top-1 78.7, top-3 92.4, AURC 0.076 (`aurc`). Temperature **0.866** brings ECE from 4.9% to 2.4% (`ece_uncalibrated` → `ece`). Abstain threshold **0.777** = the smallest max-probability whose Clopper-Pearson lower-95% bound on val selective accuracy is ≥ 0.90 (`abstain_rule`): at that threshold the model answers **67.2%** of val photos (`selective.coverage`) and is right on **90.9%** of those (`selective.selective_accuracy`, lower bound 0.900). Geo-prior β **0** (off): swept on val with no measurable gain (`reports/geoprior_sweep_ens2-siglip2-dinov2-s13.json`; paired differences in `reports/geoprior_delta_ens2-siglip2-dinov2-s13.json`). The sweep file's own `geo_prior.beta` is 0.5, `eval/calibrate.py`'s pick by point estimate; β = 0 overrides it: against β 0, the 0.5 macro-F1 gain is within noise and top-3 is worse, and larger β is worse on every metric (`docs/DECISIONS.md`, 2026-11-01). Flip test-time augmentation is off too: no measurable gain on val (`reports/tta_delta_ens2-siglip2-dinov2-s13.json`).

Val baselines for context (`reports/val_<run>.json`): best ViT-B frozen linear probe (SigLIP 2, square) macro-F1 71.6 [69.9, 73.2]; single fine-tuned DINOv2 77.7 [76.2, 79.1]; Claude zero-shot on the 340-image val dev subset: macro-F1 68.6 [63.3, 73.0], top-1 69.7 [64.9, 74.3] (`reports/claude_zeroshot_dev.json`: `macro_f1`, `top1`, `ci95`; 340 of 340 answered; prompt sha256 `9a2802fa`). That subset is smaller than, and differs from, the val set behind the other numbers here, so this is not a head-to-head comparison. The head-to-head is the pre-registered test subset in §4.2.

## 5. Known failure modes and limitations
- The most common val errors (n = 4,252) are between neighbouring categories (`reports/val_ens-siglip2-square-lpft-default-s13+dinov2-square-lpft-default-s13.json: top_confusions`, the same predictions as the served ens2 in `reports/val_metrics.json`):
  - Curb ramp defect read as sidewalk defect: 48 of 251 (19.1%). The reverse: 24 of 250 (9.6%). These two classes have the lowest F1, 0.542 and 0.625 (`val_metrics.json: per_class`).
  - Litter receptacle read as garbage or debris: 34 of 255 (13.3%). The reverse: 19 of 245 (7.8%, `val_metrics.json: confusion_matrix`).
  - Abandoned vehicle read as blocking a driveway: 33 of 253 (13.0%). The reverse: 26 of 253 (10.3%) (`val_metrics.json: confusion_matrix`).
  - Sidewalk defect read as sewer vent cover: 22 of 250 (8.8%). Traffic sign read as graffiti: 19 of 252 (7.5%) (`val_metrics.json: confusion_matrix`, as are the counts below).
  - We expected posters and graffiti to be confused, but they rarely are: 9 of 248 illegal-posting photos are read as graffiti (3.6%), and 8 of 251 graffiti photos as illegal posting (3.2%). Posters are read as traffic signs more often: 17 of 248 (6.9%).
- **There is no time holdout:** the split is by place only (`scripts/make_splits.py`), so accuracy on photos filed after the training window is unmeasured.
- Photos that are not street problems: handled by abstention + Claude's `not_a_311_issue`, not by a trained "other" class.
- Only mobile-app photos were scraped, so web-form reporters are under-represented; photos are ≤ 768 px (`scripts/fetch_images.py: MAX_SIDE`).
- **Pretraining overlap** with the backbones' web-scale data cannot be ruled out. The photos sit behind SF's own Cloudinary account, so overlap is unlikely, but it is undisclosed by the backbone providers.
- Encampment photos show people. The class is kept so those photos route to outreach rather than being misfiled; no encampment image appears in any shared material (PLAN §9).
- SF311's own photo suggestion has no published accuracy; we never claim to beat it unless `reports/sf311_app_check.csv` exists.

## 6. City-context features (not model outputs, measured on city data)
- 44.4% of new reports had a same-type report still open within 50 m (window 2025-06-15..29): `docs/evidence/city_context_stats.json: overall`. Second window 2025-11-01..15: **36.8%** (`reports/city_context_stats_2025-11-01.json: overall.already_open_nearby_pct`), with the same ordering by class (graffiti 69.6%, garbage 42.0%, blocking driveway 6.0%: `per_class.*.already_open_nearby_pct`). Across the two windows it is roughly 4 in 10, lower in the second; two two-week windows are not enough to say anything about seasons.
- Live "already reported?" and fix-time lookups: `serve/citydata.py` (open same-type reports within 75 m in the last 30 days; median / p75 days-to-close over the last 12 months, per supervisor district where n ≥ 30).

## 7. Licences and credits
Backbones (timm): SigLIP 2 ViT-B/16 384 (Apache-2.0), DINOv2 ViT-B/14 (Apache-2.0), ConvNeXt-B IN-22k (Apache-2.0). Data: DataSF 311 Cases, open data. Report text: `claude-opus-5-5`. *No DINOv3 was used.*
