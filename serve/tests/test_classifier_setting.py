"""CLASSIFIER has to name what answers POST /classify: the real model, or the stub, whose answers are made up. Without one
of the two the API doesn't start (issue #315), so nobody serves made-up answers by forgetting the setting. With the stub
it says so at startup, since a settings file copied from the old example has CLASSIFIER=stub in it."""
import importlib.util
import logging
import socket
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from serve import classifier
from serve.tests import api_harness

NAMES_NEITHER = [None, "", " ", "Model", "model ", "stub,model", "secret-looking-value"]
STUB_LINE = "CLASSIFIER=stub: /classify answers are made up. For the real model set CLASSIFIER=model (serve/README.md)."


def set_to(monkeypatch, value):
    if value is None:
        monkeypatch.delenv("CLASSIFIER", raising=False)
    else:
        monkeypatch.setenv("CLASSIFIER", value)


def fresh_app():
    """A copy of serve.app of the test's own, so that it reads CLASSIFIER again. It's found by its path: importing
    serve.app here could be its first import, and the shared copy would then keep this test's settings."""
    path = Path(classifier.__file__).with_name("app.py")
    spec = importlib.util.spec_from_file_location("serve_app_classifier_setting", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def start_on_a_taken_port(tmp_path, value):
    """The port is taken, so a server that does start ends by itself too, and fails its test instead of hanging it."""
    with socket.socket() as taken:
        taken.bind(("127.0.0.1", 0))
        taken.listen()
        process = api_harness.api_process(taken.getsockname()[1], tmp_path, CLASSIFIER=value or "")
        if value is None:
            del process["env"]["CLASSIFIER"]
        return subprocess.run(**process, capture_output=True, text=True, timeout=300)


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
    settings = tmp_path / "settings"
    settings.write_text("CLASSIFIER=stub\n")
    monkeypatch.setenv("SNAP311_ENV", str(settings))
    monkeypatch.delenv("CLASSIFIER", raising=False)
    assert fresh_app().classifier.model_version == "stub"


@pytest.mark.parametrize("name, lines", [("stub", [("snap311", logging.WARNING, STUB_LINE)]), ("model", [])])
def test_a_start_says_once_that_the_answers_are_made_up_and_only_with_the_stub(monkeypatch, caplog, name, lines):
    monkeypatch.setattr(classifier, "ModelClassifier", lambda folder: SimpleNamespace(model_version="a real one"))
    monkeypatch.setenv("CLASSIFIER", name)
    module = fresh_app()
    monkeypatch.setattr(module, "_warm_city_cache", lambda: None)
    with caplog.at_level(logging.DEBUG):
        module._startup()
    said = [(r.name, r.levelno, r.getMessage()) for r in caplog.records]
    assert [line for line in said if "CLASSIFIER" in line[2] or "made up" in line[2]] == lines


@pytest.mark.parametrize("value", [None, "", "secret-looking-value"])
def test_a_real_start_ends_with_that_line_and_no_traceback(tmp_path, allow_subprocess, value):
    allow_subprocess([sys.executable])
    done = start_on_a_taken_port(tmp_path, value)
    said = done.stderr.strip().splitlines()
    assert_the_one_line(said[-1], value)
    assert done.returncode == 1 and "Traceback" not in done.stderr and "address already in use" not in done.stderr


def test_a_real_start_with_the_stub_shows_its_line_once(tmp_path, allow_subprocess):
    allow_subprocess([sys.executable])
    done = start_on_a_taken_port(tmp_path, "stub")
    assert done.stderr.splitlines().count(STUB_LINE) == 1, done.stderr[-3000:]
    assert "address already in use" in done.stderr, "the server ended before it reached its port"
