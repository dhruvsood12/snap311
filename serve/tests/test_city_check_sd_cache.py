"""scripts/city_check_sd.py caches its downloads under SNAP311_SD_CACHE, or under serve/cache/sd (gitignored)
when that is unset, never under a path tied to one machine."""
import importlib.util
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "city_check_sd.py"


def _load():
    spec = importlib.util.spec_from_file_location("city_check_sd_under_test", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_default_cache_is_absolute_inside_the_checkout_under_serve_cache(monkeypatch):
    monkeypatch.delenv("SNAP311_SD_CACHE", raising=False)
    cache = _load().CACHE
    assert cache.is_absolute()
    assert cache == (ROOT / "serve" / "cache" / "sd").resolve()
    assert cache.is_relative_to(ROOT.resolve())


def test_default_cache_is_ignored_by_git(monkeypatch, allow_subprocess):
    allow_subprocess(["git"])
    monkeypatch.delenv("SNAP311_SD_CACHE", raising=False)
    probe = _load().CACHE / "x"
    done = subprocess.run(["git", "check-ignore", "-q", "--no-index", str(probe)], cwd=ROOT)
    assert done.returncode == 0


def test_env_var_overrides_the_default(monkeypatch, tmp_path):
    monkeypatch.setenv("SNAP311_SD_CACHE", str(tmp_path / "elsewhere"))
    assert _load().CACHE == (tmp_path / "elsewhere").resolve()


def test_empty_env_var_falls_back_to_the_default(monkeypatch):
    monkeypatch.setenv("SNAP311_SD_CACHE", "")
    assert _load().CACHE == (ROOT / "serve" / "cache" / "sd").resolve()
