"""Unit tests for eval/pixel_probe.py's compare (no images)."""
from eval import pixel_probe as X


def probe(version, crop384="a"):
    return {"pillow": version, "libjpeg_turbo": "x",
            "images": {"1": {"decode": "d", "crop384": crop384, "crop378": "c"},
                       "2": {"decode": "e", "crop384": "f", "crop378": "g"}}}


def test_identical_hashes_report_all_identical():
    res = X.compare(probe("13.0.0"), [probe("10.0.0")])
    assert res["all_identical"]
    assert res["versions"][0]["identical_crop384"] == 2


def test_one_changed_crop_is_reported():
    res = X.compare(probe("13.0.0"), [probe("10.0.0", crop384="changed")])
    assert not res["all_identical"]
    assert res["versions"][0]["identical_crop384"] == 1
    assert res["versions"][0]["identical_decode"] == 2
