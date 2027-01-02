# Why Fixline works this way

The main choices, what was tried instead, and the evidence for each. Every number names the committed file it comes from. The dated record is [DECISIONS.md](DECISIONS.md), and the research behind the training recipe is in the [original version of this page](archive/WHY.md), written at the hackathon.

## What it adds to the city apps
San Francisco's own SF311 app already suggests a request type from a photo ([city page](https://www.sf.gov/sf311-mobile-app)). So "it uses a photo" is not new. The app also shows recent requests in your neighborhood and lets you follow them. Fixline was built around what we didn't find when we read about that app on October 24, 2026, on the city's page, in its [FAQ](https://www.sf.gov/sf311-mobile-app-frequently-asked-questions) and in its [App Store listing](https://apps.apple.com/us/app/sf311/id666635420):

- **A published accuracy.** Fixline's is measured, and so are its weak spots.
- **A warning that the problem is already reported.** In the city's own data for the 17 kinds of problem Fixline knows, 44.4% of new reports in two weeks of June 2025 had an earlier report of the same kind within 50 m, filed in the 14 days before and still open. In two weeks of November 2025 it was 36.8%.
- **The usual time to a fix,** from the city's own closing times.

It also writes the San Francisco report in English, Spanish, Simplified Chinese, Filipino, Vietnamese or Russian. The city page listed five languages for the SF311 app: no Russian, but Traditional Chinese, which Fixline doesn't write.

<sub>[`city_context_stats.json`](evidence/city_context_stats.json) and [`city_context_stats_2025-11-01.json`](../reports/city_context_stats_2025-11-01.json), `overall.already_open_nearby_pct`. A match within 50 m is only a possible duplicate, so the resident decides.</sub>

## Why a trained model names the problem, and Claude doesn't
Both were scored on the same 1,020 test photos, chosen before the test. Claude Opus 5.5 got the category definitions and two example photos per category, and no training.

| Names the right category | Top-1 (95% CI) |
|---|---|
| **The trained model** | **79.8%** (77.0% to 82.4%) |
| The trained model, with Claude on the photos it is unsure about | 78.4% (76.0% to 81.1%) |
| A simple classifier on SigLIP 2's image features | 72.8% (70.1% to 76.1%) |
| Claude Opus 5.5 | 71.0% (68.2% to 74.1%) |

Asking Claude about the unsure photos was the obvious design. It didn't raise the score: 78.4% against 79.8%. The report has no paired difference between the two. Naming the problem was already the model's job, and nothing was changed because of this test. Claude does what the model can't: write the report, give a second opinion and flag a danger.

<sub>[`final_eval.json`](../reports/final_eval.json), `subset_1020`.</sub>

## Why the photos were split by place
Two residents can photograph the same pothole. If one photo is used for training and the other for testing, the score measures memory. So whole blocks of about 150 m went to one side or the other, photos of the same kind within 50 m across the line were dropped, and so were near-identical photos. This can make the score look worse than a random split would. We preferred that to one that looks too good.

<sub>[Model card, section 2](../reports/MODEL_CARD.md#2-data).</sub>

## Why it can say it isn't sure
A wrong answer can send a report to the wrong place, and asking costs two taps. Below a set confidence the app shows its top three guesses and asks. The bar was set on validation photos so that, with 95% confidence, at least 90% of the confident answers would be right. On the test photos that lower bound came out at 88.5%, a little short. The bar was not moved afterward.

<sub>`without_geo_prior.selective.selective_accuracy_lower95` in [`final_eval.json`](../reports/final_eval.json).</sub>

## Why location never changes the answer
We expected it to help: location alone picks the right category 16.3% of the time, against 5.9% by chance. Added to the image model on validation photos, it gained 0.0005 in macro-F1, well within the noise, and made the top three guesses slightly worse. So it is off. Location still finds the city, the nearby reports and the address.

<sub>[`location_signal.json`](evidence/location_signal.json), [`geoprior_delta_ens2-siglip2-dinov2-s13.json`](../reports/geoprior_delta_ens2-siglip2-dinov2-s13.json), and [DECISIONS, 2026-11-01](DECISIONS.md#2026-11-01).</sub>

## Why two models, and not three or a bigger one
The served model averages two: SigLIP 2, which was trained on images with text, and DINOv2, which was trained on images alone. A third model added 0.0022 in macro-F1 on validation photos, within the noise. It did help the top three guesses, by 0.0087, but it was sure of fewer photos. A larger SigLIP 2 needed 0.73566 to go further and got 0.73492, so it was dropped. The bar had been set first.

<sub>[`ensemble_delta_ens2-siglip2-dinov2-s13.json`](../reports/ensemble_delta_ens2-siglip2-dinov2-s13.json) and [`probe_vitl_gate.json`](../reports/probe_vitl_gate.json).</sub>

## What we can't claim
- **That it beats the SF311 app's own suggestion.** We found no published accuracy, and we haven't tested both on the same photos.
- **That it is as accurate in Los Angeles or San Diego.** The data we read there has no photos to test on ([what measuring it would take](ARCHITECTURE.md#measuring-accuracy-in-los-angeles-and-san-diego)).
- **That residents want it.** We haven't interviewed any.
- **That it replaces 311.** The city still queues, tracks and closes every report. Fixline only helps a resident prepare one.
