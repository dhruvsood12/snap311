"""Uploads are decoded only as JPEG, PNG or WebP. Any other Pillow decoder is never reached:
EPS, for one, hands the upload to Ghostscript when it is installed."""
import io
import sys
import threading
from pathlib import Path

import numpy as np
import pytest
from PIL import EpsImagePlugin, Image

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from serve.classifier import LABELS, BadImage, ModelClassifier, StubClassifier  # noqa: E402
from serve.tests.test_contracts import client  # noqa: E402,F401

EPS = b"%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 8 8\n%%EndComments\nshowpage\n%%EOF\n"


def encoded(fmt):
    buf = io.BytesIO()
    extra = {"save_all": True, "append_images": [Image.new("RGB", (8, 8), "blue")]} if fmt == "MPO" else {}
    Image.new("RGB", (8, 8), "gray").save(buf, fmt, **extra)
    return buf.getvalue()


@pytest.fixture
def eps_renders(monkeypatch):
    calls = []

    def load(self, *args, **kwargs):
        calls.append(self)
        raise OSError("the EPS decoder was reached")

    monkeypatch.setattr(EpsImagePlugin.EpsImageFile, "load", load)
    return calls


class FakePredictor:
    def __init__(self):
        self.seen = []

    def probs(self, images, latlng=None):
        self.seen.append(images[0].mode)
        return np.full((1, len(LABELS)), 1 / len(LABELS))

    def calibration(self, with_location=False):
        return 1.0, 0.5


def model_classifier():
    m = object.__new__(ModelClassifier)
    m.predictor, m.model_version, m.geo, m._lock = FakePredictor(), "fake", False, threading.Lock()
    return m


def test_the_model_classifier_refuses_eps_without_decoding_it(eps_renders):
    m = model_classifier()
    with pytest.raises(BadImage):
        m.classify(EPS)
    assert eps_renders == []
    assert m.predictor.seen == []


def test_the_stub_classifier_refuses_eps(eps_renders):
    with pytest.raises(BadImage):
        StubClassifier().classify(EPS)
    assert eps_renders == []


def test_classify_answers_400_to_an_eps_upload(client, eps_renders):
    r = client.post("/classify", files={"image": ("p.jpg", EPS, "image/jpeg")})
    assert r.status_code == 400
    assert eps_renders == []


@pytest.mark.parametrize("fmt", ["JPEG", "MPO", "PNG", "WEBP"])
def test_both_classifiers_still_read_the_formats_the_app_and_contract_use(fmt):
    data = encoded(fmt)
    assert StubClassifier().classify(data)["model_version"] == "stub"
    m = model_classifier()
    assert m.classify(data)["model_version"] == "fake"
    assert m.predictor.seen == ["RGB"]
