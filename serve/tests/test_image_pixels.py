"""An upload's pixel count is capped before it is decoded. A small file can declare a huge
image: a 13000 x 13000 gray PNG is under 200 KB and decodes to more than 600 MB."""
import io
import sys
import threading
from pathlib import Path

import numpy as np
import pytest
from PIL import Image, ImageFile

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import serve.classifier as classifier_module
from serve.classifier import LABELS, MAX_IMAGE_PIXELS, BadImage, ModelClassifier, StubClassifier, TooManyPixels
from serve.tests.test_contracts import client

__all__ = ["client"]


def encoded(size, fmt="PNG", mode="L"):
    buf = io.BytesIO()
    Image.new(mode, size, 128 if mode == "L" else (120, 90, 60)).save(buf, fmt)
    return buf.getvalue()


@pytest.fixture(scope="module")
def over_the_cap():
    return encoded((5001, 5000))


@pytest.fixture
def decodes(monkeypatch):
    calls = []
    real = ImageFile.ImageFile.load

    def load(self, *args, **kwargs):
        calls.append(self.size)
        return real(self, *args, **kwargs)

    monkeypatch.setattr(ImageFile.ImageFile, "load", load)
    return calls


class FakePredictor:
    def __init__(self):
        self.seen = []

    def probs(self, images, latlng=None):
        self.seen.append(images[0].size)
        return np.full((1, len(LABELS)), 1 / len(LABELS))

    def calibration(self, with_location=False):
        return 1.0, 0.5


def model_classifier():
    m = object.__new__(ModelClassifier)
    m.predictor, m.model_version, m.geo, m._lock = FakePredictor(), "fake", False, threading.Lock()
    return m


def test_the_cap_admits_a_24_megapixel_phone_photo_and_refuses_a_48_megapixel_one():
    assert 5712 * 4284 <= MAX_IMAGE_PIXELS < 8064 * 6048


def test_the_model_classifier_refuses_an_image_over_the_cap_without_decoding_it(over_the_cap, decodes):
    assert len(over_the_cap) < 100_000
    m = model_classifier()
    with pytest.raises(TooManyPixels):
        m.classify(over_the_cap)
    assert decodes == []
    assert m.predictor.seen == []


def test_the_stub_classifier_refuses_an_image_over_the_cap(over_the_cap):
    with pytest.raises(TooManyPixels):
        StubClassifier().classify(over_the_cap)


def test_too_many_pixels_is_a_bad_image():
    assert issubclass(TooManyPixels, BadImage)


@pytest.mark.parametrize("fmt,mode", [("PNG", "L"), ("JPEG", "RGB"), ("WEBP", "RGB")])
def test_every_upload_format_is_capped(monkeypatch, decodes, fmt, mode):
    monkeypatch.setattr(classifier_module, "MAX_IMAGE_PIXELS", 64)
    m = model_classifier()
    with pytest.raises(TooManyPixels):
        m.classify(encoded((13, 5), fmt, mode))
    assert decodes == []
    with pytest.raises(TooManyPixels):
        StubClassifier().classify(encoded((13, 5), fmt, mode))


def test_pillows_own_bomb_refusal_is_reported_as_too_many_pixels(monkeypatch):
    monkeypatch.setattr(Image, "MAX_IMAGE_PIXELS", 10)
    with pytest.raises(TooManyPixels):
        model_classifier().classify(encoded((13, 5)))
    with pytest.raises(TooManyPixels):
        StubClassifier().classify(encoded((13, 5)))


def test_an_image_exactly_at_the_cap_is_classified(monkeypatch):
    monkeypatch.setattr(classifier_module, "MAX_IMAGE_PIXELS", 64)
    m = model_classifier()
    m.classify(encoded((16, 4)))
    assert m.predictor.seen == [(16, 4)]
    assert StubClassifier().classify(encoded((16, 4)))["model_version"] == "stub"


def test_classify_answers_413_to_an_image_over_the_cap(client, over_the_cap):
    r = client.post("/classify", files={"image": ("bomb.png", over_the_cap, "image/png")})
    assert r.status_code == 413
    assert r.json() == {"detail": "image has more than 25 megapixels"}


def test_classify_still_answers_200_to_a_phone_sized_photo(client):
    r = client.post("/classify", files={"image": ("photo.jpg", encoded((1280, 960), "JPEG", "RGB"), "image/jpeg")})
    assert r.status_code == 200
