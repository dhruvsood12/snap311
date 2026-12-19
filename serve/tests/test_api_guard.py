"""netguard's run-time check: a process the allowlist lets start is still refused when its command line starts the
API (netguard.API_START) and its environment fails api_harness.assert_loopback. Each test here starts the API on
purpose without the harness's environment, so test_api_scan.py lists them in DELIBERATE."""
import shutil
import subprocess
import sys

import pytest

from serve.tests import api_harness
from serve.tests.netguard import API_START, NetworkBlocked
from serve.tests.test_api_harness import REAL

TRUE = shutil.which("true") or "/usr/bin/true"
GLUED = [["-muvicorn", "--app-dir", "serve", "app:app"], ["-mserve.citydata", "--warm"],
         ["-m", "x", "--app-dir=serve", "app:app"], ["-m", "serve.citydata", "--warm"],
         ["fastapi", "run", "serve/app.py"], ["fastapi", "dev", "serve/app.py"], ["-m", "fastapi", "run"],
         ["-mfastapi", "dev"], ["python", "serve/app.py"], ["/venv/bin/python3.12", "-u", "/repo/serve/app.py"],
         ["python3", "./serve/app.py"],
         ["/venv/bin/fastapi", "run", "x.py"]]
IDS = ["-muvicorn", "-mserve", "--app-dir=serve", "-m serve", "fastapi run", "fastapi dev", "-m fastapi",
       "-mfastapi", "serve/app.py", "abs serve/app.py", "./serve/app.py", "fastapi path"]


@pytest.mark.parametrize("tail", GLUED, ids=IDS)
def test_the_guard_refuses_each_spelling_of_an_api_start_without_a_loopback_env(tail, allow_subprocess, no_network):
    """The executable is true, which ignores its arguments, so a guard that failed to refuse would start nothing
    that reaches a host: the check reads the command line, whatever the executable."""
    allow_subprocess(["true"])
    start = len(no_network)
    with pytest.raises(NetworkBlocked):
        subprocess.Popen([TRUE, *tail], env=api_harness.Environment({**api_harness.FIXED, **REAL}))
    assert [event for event, _ in no_network[start:]] == ["subprocess.Popen"]
    del no_network[start:]


@pytest.mark.parametrize("env", ["real", "none"])
def test_the_guard_refuses_a_process_that_starts_the_api_without_a_loopback_env(env, allow_subprocess, no_network):
    allow_subprocess([sys.executable])
    argv = api_harness.api_process(8765, "/nonexistent/snap311-none")["args"]
    start = len(no_network)
    with pytest.raises(NetworkBlocked):
        if env == "real":
            subprocess.Popen(argv, env=api_harness.Environment({**api_harness.FIXED, **REAL}))
        else:
            subprocess.Popen(argv)
    assert [event for event, _ in no_network[start:]] == ["subprocess.Popen"]
    del no_network[start:]


@pytest.mark.parametrize("tail", [["status"], ["-m", "pytest", "serve/tests"], ["serve/application.py"],
                                  ["myserve/app.py"], ["py_compile", "serve/app.py"], ["git", "diff", "serve/app.py"],
                                  ["python", "myserve/app.py"], ["fastapi", "--version"], ["-m", "fastapix"]])
def test_the_api_start_pattern_leaves_other_commands_alone(tail):
    assert API_START.search(" ".join(["true", *tail])) is None


@pytest.mark.parametrize("command", ["serve/app.py", "./serve/app.py --port 1", "/repo/serve/app.py"])
def test_the_api_start_pattern_sees_the_file_run_as_the_executable(command):
    assert API_START.search(command)
