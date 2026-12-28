"""Classifiers behind POST /classify (contracts/classify.response.schema.json).

CLASSIFIER=stub   deterministic fake from the image hash: made-up answers, for development and tests
CLASSIFIER=model  ml.infer.Predictor on MODEL_ARTIFACT_DIR (temperature, abstain threshold and
                  geo-prior beta come from the artifact's model_meta.json, set by B on val)
Anything else, or nothing, and the API does not start (issue #315).
"""
import hashlib
import io
import json
import os
import threading
import time
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
CATEGORIES = json.loads((ROOT / "contracts" / "categories.json").read_text())["classes"]
LABELS = [c["label"] for c in CATEGORIES]
BY_LABEL = {c["label"]: c for c in CATEGORIES}
UNCALIBRATED_THRESHOLD = 0.5  # used only until B's calibration fills abstain_threshold
UPLOAD_FORMATS = ("JPEG", "PNG", "WEBP")
MAX_IMAGE_PIXELS = 25_000_000
MAX_ASPECT_RATIO = 20


class BadImage(ValueError):
    """The upload is not a JPEG, PNG or WebP image: a client error, unlike a classifier failure.
    Other formats are never decoded, so an upload can't reach decoders such as EPS (Ghostscript)."""


class TooManyPixels(BadImage):
    """The upload declares more than MAX_IMAGE_PIXELS pixels. It is refused from its header, before any pixel is
    decoded: a file of a few hundred KB can declare an image that takes hundreds of MB to decode."""


class TooElongated(BadImage):
    """The upload's long side is more than MAX_ASPECT_RATIO times its short side. The model's resize scales the short
    side up to its input size, so a 65500 x 1 image of a few KB would become one of 25 million by 384 pixels."""


def _open(image_bytes):
    """The upload, opened from its header only, for both classifiers. Raises BadImage for anything that is not a JPEG,
    PNG or WebP image, TooManyPixels when the header declares more than MAX_IMAGE_PIXELS pixels and TooElongated when
    its sides are more than MAX_ASPECT_RATIO to 1, so the caller decodes only an image whose size and shape are
    already known to be allowed."""
    try:
        img = Image.open(io.BytesIO(image_bytes), formats=UPLOAD_FORMATS)
    except Image.DecompressionBombError as e:
        raise TooManyPixels(str(e)) from e
    except Exception as e:
        raise BadImage(str(e)) from e
    if img.width * img.height > MAX_IMAGE_PIXELS:
        raise TooManyPixels(f"{img.width} x {img.height} pixels is over the cap of {MAX_IMAGE_PIXELS}")
    if max(img.size) > MAX_ASPECT_RATIO * min(img.size):
        raise TooElongated(f"{img.width} x {img.height} is more than {MAX_ASPECT_RATIO} to 1")
    return img


def _response(probs, threshold, model_version, used_location, t0):
    order = np.argsort(-probs)[:3]
    top_k = [{"label": LABELS[i], "display_name": BY_LABEL[LABELS[i]]["display_name"],
              "agency": BY_LABEL[LABELS[i]]["primary_agency"], "prob": round(float(probs[i]), 4)}
             for i in order]
    return {"model_version": model_version, "top_k": top_k, "abstain": bool(top_k[0]["prob"] < threshold),
            "abstain_threshold": float(threshold), "latency_ms": round((time.perf_counter() - t0) * 1000, 1),
            "used_location": bool(used_location)}


class StubClassifier:
    model_version = "stub"

    def classify(self, image_bytes, latlng=None):
        t0 = time.perf_counter()
        img = _open(image_bytes)
        try:
            img.verify()
        except Exception as e:
            raise BadImage(str(e)) from e
        seed = int.from_bytes(hashlib.sha256(image_bytes).digest()[:8], "big")
        logits = np.random.default_rng(seed).normal(0, 1.5, len(LABELS))
        probs = np.exp(logits) / np.exp(logits).sum()
        return _response(probs, 0.55, self.model_version, False, t0)


class ModelClassifier:
    def __init__(self, artifact_dir):
        from ml.infer import Predictor

        self.predictor = Predictor.from_artifact(artifact_dir)
        meta = self.predictor.meta
        if meta["classes"] != LABELS:
            raise ValueError("artifact class order != contracts/categories.json")
        self.model_version = meta["model_version"]
        self.geo = bool(meta.get("geo_prior_beta"))
        self._lock = threading.Lock()

    def classify(self, image_bytes, latlng=None):
        t0 = time.perf_counter()
        img = _open(image_bytes)
        with self._lock:
            try:
                img = img.convert("RGB")
            except Exception as e:
                raise BadImage(str(e)) from e
            probs = self.predictor.probs([img], latlng=[latlng] if latlng else None)[0]
        _, threshold = self.predictor.calibration(with_location=latlng is not None)
        return _response(probs, threshold or UNCALIBRATED_THRESHOLD, self.model_version,
                         self.geo and latlng is not None, t0)


def make_classifier():
    """The classifier CLASSIFIER names. The stub's answers look real, so it is never a default: without one of the two
    names this ends the process, with one line that doesn't repeat the value."""
    named = os.environ.get("CLASSIFIER")
    if named == "model":
        return ModelClassifier(os.environ.get("MODEL_ARTIFACT_DIR", str(ROOT / "artifacts" / "latest")))
    if named == "stub":
        return StubClassifier()
    raise SystemExit(f"CLASSIFIER is {'set to something else' if named else 'not set'}, so the API does not start: use "
                     "CLASSIFIER=model for the real model, or CLASSIFIER=stub for made-up answers, for development and "
                     "tests only (serve/README.md)")
