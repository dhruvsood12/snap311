"""CLASSIFIER has to name what answers POST /classify: the real model, or the stub, whose answers are made up. Without one
of the two the API doesn't start (issue #315), so nobody serves made-up answers by forgetting the setting."""
import importlib.util
import socket
import subprocess
import sys

import pytest

from serve import classifier
from serve.tests import api_harness

NAMES_NEITHER = [None, "", " ", "Model", "model ", "stub,model", "secret-looking-value"]


def set_to(monkeypatch, value):
    if value is None:
        monkeypatch.delenv("CLASSIFIER", raising=False)
    else:
        monkeypatch.setenv("CLASSIFIER", value)


def assert_the_one_line(text, value):
    assert "\n" not in text and text.startswith("CLASSIFIER is "), text
    assert "CLASSIFIER=model" in text and "CLASSIFIER=stub" in text and "serve/README.md" in text
    assert ("is not set" in text) is not bool(value) and "secret-looking" not in text


@pytest.mark.parametrize("value", NAMES_NEITHER)
def test_without_one_of_the_two_names_there_is_no_classifier(monkeypatch, value):
    set_to(monkeypatch, value)
    with pytest.raises(SystemExit) as refused:
        classifier.make_classifier()
    assert_the_one_line(refused.value.code, value)


def test_each_name_gives_its_own_classifier(monkeypatch):
    monkeypatch.setattr(classifier, "ModelClassifier", lambda folder: ("the real model", folder))
    monkeypatch.setenv("MODEL_ARTIFACT_DIR", "artifacts/some-model")
    monkeypatch.setenv("CLASSIFIER", "model")
    assert classifier.make_classifier() == ("the real model", "artifacts/some-model")
    monkeypatch.setenv("CLASSIFIER", "stub")
    assert type(classifier.make_classifier()) is classifier.StubClassifier


def test_the_name_can_come_from_the_settings_file(monkeypatch, tmp_path):
    import serve.app as appmod

    settings = tmp_path / "settings"
    settings.write_text("CLASSIFIER=stub\n")
    monkeypatch.setenv("SNAP311_ENV", str(settings))
    monkeypatch.delenv("CLASSIFIER", raising=False)
    spec = importlib.util.spec_from_file_location("serve_app_classifier_setting", appmod.__file__)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.classifier.model_version == "stub"


@pytest.mark.parametrize("value", [None, "", "secret-looking-value"])
def test_a_real_start_ends_with_that_line_and_no_traceback(tmp_path, allow_subprocess, value):
    """The port is taken, so a server that does start ends by itself too, and fails this test instead of hanging it."""
    allow_subprocess([sys.executable])
    with socket.socket() as taken:
        taken.bind(("127.0.0.1", 0))
        taken.listen()
        process = api_harness.api_process(taken.getsockname()[1], tmp_path, CLASSIFIER=value or "")
        if value is None:
            del process["env"]["CLASSIFIER"]
        done = subprocess.run(**process, capture_output=True, text=True, timeout=300)
    said = done.stderr.strip().splitlines()
    assert_the_one_line(said[-1], value)
    assert done.returncode == 1 and "Traceback" not in done.stderr and "address already in use" not in done.stderr
