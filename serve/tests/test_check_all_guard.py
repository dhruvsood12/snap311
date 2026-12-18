import os
import re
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


NPM_COMMAND = re.compile(r"\bnpm\s+(ci|install|i|add|update)\b")


def command_lines():
    lines = [line.strip() for line in SCRIPT.read_text().splitlines()]
    return [line for line in lines if not line.startswith(("echo ", "printf ", "#"))]


def test_the_install_is_offline_only_and_no_online_npm_install_remains():
    installs = [line for line in command_lines() if NPM_COMMAND.search(line)]
    assert installs == ['npm ci --offline --no-audit --no-fund >"$npmlog" 2>&1']
    assert all("--offline" in line for line in installs)


def test_every_npx_line_refuses_to_download_a_missing_package():
    npx_lines = [line for line in command_lines() if re.search(r"\bnpx\b", line)]
    assert npx_lines
    assert all(re.search(r"\bnpx\s+--no\s+--offline\s+--\s+\S", line) for line in npx_lines)
    assert not re.search(r"\bnpx\s+tsc\b", SCRIPT.read_text())


def test_npm_is_made_offline_before_the_first_npm_or_npx_command():
    lines = command_lines()
    exports = [i for i, line in enumerate(lines) if line == "export npm_config_offline=true"]
    first = [i for i, line in enumerate(lines) if re.search(r"\b(npm|npx)\s+\S", line)]
    assert len(exports) == 1 and first
    assert exports[0] < first[0]
    assert "registry" not in SCRIPT.read_text().lower().replace("npm cache", "")


def tsc_in_source():
    text = SCRIPT.read_text()
    start = text.index("tsc_in() {")
    return text[start:text.index("\n}\n", start) + len("\n}\n")]


def test_the_tsc_line_passes_noemit_after_the_double_dash(tmp_path):
    line = next(line for line in command_lines() if re.search(r"\bnpx\b", line))
    assert re.search(r"\bnpx\s+--no\s+--offline\s+--\s+tsc\s+--noEmit\b", line)
    root = tmp_path / "root"
    (root / "mobile" / "node_modules").mkdir(parents=True)
    (root / "mobile" / "package.json").write_text("{}")
    (root / "mobile" / "package-lock.json").write_text("{}")
    (root / "mobile" / "node_modules" / ".package-lock.json").write_text("{}")
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    stub = bin_dir / "npx"
    stub.write_text('#!/bin/bash\necho "$@" >> "$NPX_LOG"\nexit 0\n')
    stub.chmod(0o755)
    log = tmp_path / "npx.log"
    env = {**os.environ, "PATH": f"{bin_dir}:{os.environ['PATH']}", "NPX_LOG": str(log), "ROOT": str(root)}
    done = subprocess.run(["/bin/bash", "-c", tsc_in_source() + "tsc_in mobile"], env=env,
                          capture_output=True, text=True, timeout=60)
    assert done.returncode == 0
    assert log.read_text().splitlines() == ["--no --offline -- tsc --noEmit"]


def install_source():
    text = SCRIPT.read_text()
    start = text.index("npm_ci_offline() {")
    return text[start:text.index("\n}\n", start) + len("\n}\n")]


ENOTCACHED = (
    "npm error code ENOTCACHED\n"
    "npm error request to https://registry.npmjs.org/left-pad/-/left-pad-1.3.0.tgz failed: cache mode is "
    "'only-if-cached' but no cached response is available.\n"
    "npm error A complete log of this run can be found in: /nonexistent/npm-debug.log\n"
)


def run_install(tmp_path, npm_output, npm_rc):
    root = tmp_path / "root"
    (root / "mobile").mkdir(parents=True)
    out = tmp_path / "logs"
    out.mkdir()
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    (tmp_path / "npm.out").write_text(npm_output)
    stub = bin_dir / "npm"
    stub.write_text(f'#!/bin/bash\necho "$@" >> "$NPM_LOG"\ncat "$NPM_OUT" >&2\nexit {npm_rc}\n')
    stub.chmod(0o755)
    log = tmp_path / "npm.log"
    env = {**os.environ, "PATH": f"{bin_dir}:{os.environ['PATH']}", "NPM_LOG": str(log),
           "NPM_OUT": str(tmp_path / "npm.out"), "ROOT": str(root), "OUT": str(out)}
    done = subprocess.run(["/bin/bash", "-c", install_source() + 'cd "$ROOT/mobile" || exit 9\nnpm_ci_offline mobile'],
                          env=env, capture_output=True, text=True, timeout=60)
    return done, npm_calls(log), out


def test_a_failed_offline_install_names_the_package_and_leaves_the_online_install_to_the_owner(tmp_path):
    done, calls, out = run_install(tmp_path, ENOTCACHED, 1)
    assert done.returncode == 1
    assert calls == ["ci --offline --no-audit --no-fund"]
    assert "left-pad/-/left-pad-1.3.0.tgz" in done.stderr and "ENOTCACHED" in done.stderr
    assert "one-time online 'npm ci'" in done.stderr and "manual step for Dhruv, the owner" in done.stderr
    assert "never downloads" in done.stderr
    assert "ENOTCACHED" in done.stdout
    assert len(list(out.glob("npm-ci-mobile.*"))) == 1


def test_a_successful_offline_install_returns_0_quietly(tmp_path):
    done, calls, _ = run_install(tmp_path, "added 3 packages\n", 0)
    assert done.returncode == 0
    assert calls == ["ci --offline --no-audit --no-fund"]
    assert done.stderr == "" and "added 3 packages" in done.stdout
