"""ModelClassifier on the real artifact. Skipped unless torch, timm and the weights are present,
so CI (stub only) skips it; run it locally after fetching the release into artifacts/."""
import csv
import json
import os
import sys
import threading
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
ARTIFACT = Path(os.environ.get("MODEL_ARTIFACT_DIR", ROOT / "artifacts" / "ens2-siglip2-dinov2-s13"))

pytest.importorskip("torch")
pytest.importorskip("timm")
if not (ARTIFACT / "model_meta.json").exists():
    pytest.skip(f"no artifact at {ARTIFACT}", allow_module_level=True)

from serve.classifier import BadImage, ModelClassifier
from serve.tests.test_contracts import jpeg, validate


def photo():
    row = next(csv.DictReader(open(ROOT / "reports" / "claude_prompt_dev_ids.csv")))
    path = ROOT / "data" / row["path"]
    return path.read_bytes() if path.exists() else jpeg()


@pytest.fixture(scope="module")
def model():
    return ModelClassifier(str(ARTIFACT))


def test_real_model_response_matches_the_contract_and_calibration(model):
    meta = json.loads((ARTIFACT / "model_meta.json").read_text())
    r = model.classify(photo(), (37.7599, -122.4148))
    validate(r, "classify.response.schema.json")
    assert r["model_version"] == meta["model_version"]
    assert r["abstain_threshold"] == pytest.approx(meta["abstain_threshold"])
    assert r["abstain"] == (r["top_k"][0]["prob"] < meta["abstain_threshold"])


def test_concurrent_requests_match_a_single_request(model):
    image = photo()
    alone = model.classify(image)["top_k"]
    results, errors = [], []

    def call():
        try:
            results.append(model.classify(image)["top_k"])
        except Exception as e:
            errors.append(e)

    threads = [threading.Thread(target=call) for _ in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert not errors and len(results) == 4
    assert all(r == alone for r in results)


def test_real_model_reports_an_unreadable_upload_as_bad_image(model):
    with pytest.raises(BadImage):
        model.classify(b"not an image")
