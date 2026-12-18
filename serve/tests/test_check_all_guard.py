import os
import shutil
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "check_all.sh"
GIT = shutil.which("git")


@pytest.fixture(autouse=True)
def _bash_and_git(allow_subprocess):
    allow_subprocess(["bash", "git"])


def make_repo(tmp_path, name="repo"):
    repo = tmp_path / name
    (repo / "scripts").mkdir(parents=True)
    shutil.copy(SCRIPT, repo / "scripts" / "check_all.sh")
    for d in ("mobile", "convex"):
        (repo / d).mkdir()
    subprocess.run([GIT, "init", "-q", str(repo)], check=True, capture_output=True)
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    log = tmp_path / "npm.log"
    stub = bin_dir / "npm"
    stub.write_text('#!/bin/bash\necho "$@" >> "$NPM_LOG"\nexit 1\n')
    stub.chmod(0o755)
    return repo, bin_dir, log


def run_check_all(repo, bin_dir, log):
    env = {**os.environ, "PATH": f"{bin_dir}:{os.environ['PATH']}", "NPM_LOG": str(log),
           "CHECK_ALL_LOCKED": "1"}
    return subprocess.run(["/bin/bash", str(repo / "scripts" / "check_all.sh")], cwd=repo, env=env,
                          capture_output=True, text=True, timeout=120)


def npm_calls(log):
    return log.read_text().splitlines() if log.exists() else []


@pytest.mark.parametrize("d", ["mobile", "convex"])
def test_a_symlinked_node_modules_stops_the_run_before_npm(tmp_path, d):
    repo, bin_dir, log = make_repo(tmp_path)
    elsewhere = tmp_path / "other" / "node_modules"
    elsewhere.mkdir(parents=True)
    (repo / d / "node_modules").symlink_to(elsewhere)
    done = run_check_all(repo, bin_dir, log)
    assert done.returncode != 0
    assert f"{d}/node_modules" in done.stderr and "npm ci --offline" in done.stderr
    assert npm_calls(log) == []
    assert list(elsewhere.iterdir()) == []


def test_a_symlink_to_a_directory_inside_the_worktree_is_still_refused(tmp_path):
    repo, bin_dir, log = make_repo(tmp_path)
    (repo / "real_modules").mkdir()
    (repo / "mobile" / "node_modules").symlink_to(repo / "real_modules")
    done = run_check_all(repo, bin_dir, log)
    assert done.returncode != 0 and "npm ci --offline" in done.stderr
    assert npm_calls(log) == []


def test_a_real_directory_that_resolves_outside_stops_the_run_before_npm(tmp_path):
    repo, bin_dir, log = make_repo(tmp_path)
    outside = tmp_path / "outside"
    (outside / "node_modules").mkdir(parents=True)
    (repo / "mobile").rmdir()
    (repo / "mobile").symlink_to(outside)
    done = run_check_all(repo, bin_dir, log)
    assert done.returncode != 0 and "npm ci --offline" in done.stderr
    assert npm_calls(log) == []


def guard_source():
    text = SCRIPT.read_text()
    start = text.index("REALROOT=")
    return text[start:text.index("\ndone\n", start) + len("\ndone\n")]


def test_a_real_local_node_modules_passes_the_guard(tmp_path):
    repo, _, _ = make_repo(tmp_path)
    for d in ("mobile", "convex"):
        (repo / d / "node_modules").mkdir()
    done = subprocess.run(["/bin/bash", "-c", f'ROOT="{repo}"; cd "$ROOT"; {guard_source()}\necho guard-ok'],
                          capture_output=True, text=True, timeout=60)
    assert done.returncode == 0 and "guard-ok" in done.stdout and done.stderr == ""


def test_a_missing_node_modules_passes_the_guard(tmp_path):
    repo, _, _ = make_repo(tmp_path)
    done = subprocess.run(["/bin/bash", "-c", f'ROOT="{repo}"; cd "$ROOT"; {guard_source()}\necho guard-ok'],
                          capture_output=True, text=True, timeout=60)
    assert done.returncode == 0 and "guard-ok" in done.stdout


def test_a_worktree_path_with_spaces_still_refuses_a_symlink(tmp_path):
    repo, bin_dir, log = make_repo(tmp_path, "my work tree")
    elsewhere = tmp_path / "other dir" / "node_modules"
    elsewhere.mkdir(parents=True)
    (repo / "convex" / "node_modules").symlink_to(elsewhere)
    done = run_check_all(repo, bin_dir, log)
    assert done.returncode != 0 and "npm ci --offline" in done.stderr
    assert npm_calls(log) == []


def test_a_worktree_path_with_spaces_still_passes_a_real_directory(tmp_path):
    repo, _, _ = make_repo(tmp_path, "my work tree")
    for d in ("mobile", "convex"):
        (repo / d / "node_modules").mkdir()
    done = subprocess.run(["/bin/bash", "-c", 'ROOT="$1"; cd "$ROOT"; ' + guard_source() + "\necho guard-ok", "x", str(repo)],
                          capture_output=True, text=True, timeout=60)
    assert done.returncode == 0 and "guard-ok" in done.stdout and done.stderr == ""
