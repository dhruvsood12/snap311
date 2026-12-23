# ml/

The code that trained the image model, and the code that runs it. The model averages the probabilities of two fine-tuned networks, SigLIP 2 and DINOv2, and picks one of 17 kinds of street problem. Its results and limits are in the [model card](../reports/MODEL_CARD.md).

Nothing in this folder may read the test set. `data.py` refuses it, and [CI fails](../scripts/guard_repo.py) if code here names the test files. Only two scripts in [eval/](../eval/README.md) may read it.

## The scripts
In the order training uses them:
| Script | What it does |
|---|---|
| `data.py` | Loads the training and validation photos and crops them. The model sees pixels only |
| `extract_features.py` | Runs each unchanged network over the photos and saves what it outputs |
| `probe.py` | Fits a simple classifier on those outputs: the baseline, and the starting point for fine-tuning |
| `train.py` | Fine-tunes one network and keeps the version that scores best on validation photos |
| `geoprior.py` | Builds a table of which problems are common where. The served model doesn't use it |
| `export.py` | Packs one or more finished runs into the folder the API loads |
| `infer.py` | Runs the packed model. The API and the evaluation scripts both use it |
| `vitl_gate.py` | Checks whether a larger network scored well enough to be fine-tuned. [Neither candidate did](../docs/DECISIONS.md#2026-11-30) |

Shell scripts for the same steps:
- `run_a1.sh`: the features and the simple classifiers, for three networks and two crops.
- `farmshare/`: batch jobs for a Slurm cluster.
- `pod/`: rented GPUs. `ship.sh`, `cloud_run.sh` and `pull.sh` were written for the larger-network experiment and weren't used, because [its first stage ran on a Mac](../docs/DECISIONS.md#2026-11-27) and nothing passed it.

## Run it
- **The served model:** the weights aren't in git. [CONTRIBUTING.md](../CONTRIBUTING.md#things-that-dont-belong-in-git) says how to get them.
- **Training:** install `ml/requirements.txt` and fetch the photos with `scripts/fetch_images.py`. Then run each script as a module, such as `python -m ml.train --help`.
- **Tests:** this folder has none of its own. One in `serve/tests` runs the real model through `infer.py`, and skips without PyTorch or the weights:
```bash
python -m pytest -q serve/tests/test_model_classifier.py
```

The files that training hands to the evaluation are described in [contracts/predictor.md](../contracts/predictor.md). In the docstrings, A is the person who trained the model at the hackathon and B the one who evaluated it ([A's original brief](../docs/archive/roles/A-training.md)).
