"""sf_isolated (serve/tests/sf_isolation.py) keeps a test's serve.citydata threads inside the test. A child pytest,
under the network guard, runs two tests whose SF threads are forced to run after the test body returns: a
get_context worker that outlives its join, and a fix-time refresh. Each is followed by a test with no stubs that
waits for anything late, so no later stub can catch a late call. The guarded child exits non-zero if any name that
is not loopback was looked up at any point, from any thread, so a late thread that reached the real DataSF host
fails this test."""
import subprocess
import sys

from serve.tests.netguard import guarded_child

INNER = '''
import time

from serve import citydata as C
from serve.tests.netguard import no_network
from serve.tests.sf_isolation import sf_isolated

LAT, LNG = 37.80124, -122.44770


def test_1_a_worker_that_outlives_its_join(monkeypatch, tmp_path):
    monkeypatch.setattr(C, "CACHE_PATH", tmp_path / "none.json")
    monkeypatch.setattr(C, "_refresh_async", lambda label: None)
    monkeypatch.setattr(C, "TIMEOUT_LIVE_S", 0.2)
    monkeypatch.setattr(C, "_soql", lambda params, timeout: [])
    real = C.nearby_open

    def late(*args, **kwargs):
        time.sleep(1.5)
        return real(*args, **kwargs)

    monkeypatch.setattr(C, "nearby_open", late)
    assert C.get_context("graffiti", LAT, LNG)["nearby_checked"] is False


def test_2_anything_late_runs_now():
    time.sleep(1.5)


def test_3_a_refresh_that_runs_after_the_body(monkeypatch, tmp_path):
    monkeypatch.setattr(C, "CACHE_PATH", tmp_path / "none.json")
    monkeypatch.setattr(C, "_soql", lambda params, timeout: [])
    real = C._refresh

    def late(label):
        time.sleep(0.3)
        return real(label)

    monkeypatch.setattr(C, "_refresh", late)
    C.get_context("pavement_defect", LAT, LNG)


def test_4_anything_late_runs_now():
    time.sleep(1.0)
'''


def test_sf_threads_forced_to_run_late_never_resolve_a_real_host(tmp_path, allow_subprocess):
    allow_subprocess([sys.executable])
    inner = tmp_path / "test_inner.py"
    inner.write_text(INNER, encoding="utf-8")
    code = ("import pytest, sys\n"
            f"sys.exit(pytest.main(['-q', '-p', 'no:cacheprovider', '-p', 'no:randomly', '--rootdir', "
            f"{str(tmp_path)!r}, {str(inner)!r}]))")
    r = subprocess.run(guarded_child(code), capture_output=True, text=True, cwd=tmp_path, timeout=120)
    assert r.returncode == 0, (r.stdout + r.stderr)[-3000:]
    assert "4 passed" in r.stdout and "error" not in r.stdout.lower()
