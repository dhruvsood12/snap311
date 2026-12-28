"""An upload's pixel count and shape are capped before it is decoded, and one upload is decoded at a
time. A small file can declare a huge image: a 13000 x 13000 gray PNG is under 200 KB and decodes to
more than 600 MB. A long thin one is as bad: the model's resize makes the short side 384 pixels, so a
600 x 1 JPEG of under 1 KB becomes 230400 x 384."""
import io
import sys
import threading
from pathlib import Path

import numpy as np
import pytest
from PIL import Image, ImageFile

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import serve.classifier as classifier_module
from serve.classifier import (LABELS, MAX_ASPECT_RATIO, MAX_IMAGE_PIXELS, BadImage, ModelClassifier, StubClassifier,
                              TooElongated, TooManyPixels)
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


def test_the_ratio_cap_admits_a_phone_panorama():
    assert 16382 <= MAX_ASPECT_RATIO * 3628


@pytest.mark.parametrize("size", [(600, 1), (1, 600), (4000, 12)])
@pytest.mark.parametrize("fmt,mode", [("PNG", "L"), ("JPEG", "RGB"), ("WEBP", "RGB")])
def test_a_long_thin_image_is_refused_without_decoding_it(decodes, size, fmt, mode):
    m = model_classifier()
    with pytest.raises(TooElongated):
        m.classify(encoded(size, fmt, mode))
    assert decodes == []
    assert m.predictor.seen == []
    with pytest.raises(TooElongated):
        StubClassifier().classify(encoded(size, fmt, mode))


def test_too_elongated_is_a_bad_image_and_not_too_many_pixels():
    assert issubclass(TooElongated, BadImage) and not issubclass(TooElongated, TooManyPixels)


@pytest.mark.parametrize("size", [(8 * MAX_ASPECT_RATIO, 8), (8, 8 * MAX_ASPECT_RATIO)])
def test_an_image_exactly_at_the_ratio_cap_is_classified(size):
    m = model_classifier()
    m.classify(encoded(size))
    assert m.predictor.seen == [size]
    assert StubClassifier().classify(encoded(size))["model_version"] == "stub"


def test_classify_answers_400_to_a_long_thin_image(client):
    r = client.post("/classify", files={"image": ("strip.jpg", encoded((600, 1), "JPEG", "RGB"), "image/jpeg")})
    assert r.status_code == 400
    assert r.json() == {"detail": "image's long side is more than 20 times its short side"}


def test_the_model_classifier_decodes_one_upload_at_a_time(decodes):
    m = model_classifier()
    image = encoded((64, 48))
    with m._lock:
        waiting = threading.Thread(target=m.classify, args=(image,))
        waiting.start()
        waiting.join(timeout=0.5)
        assert waiting.is_alive()
        assert decodes == []
    waiting.join(timeout=10)
    assert not waiting.is_alive()
    assert decodes and m.predictor.seen == [(64, 48)]
