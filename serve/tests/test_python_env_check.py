"""scripts/check_python_env.py compares the installed Python packages with serve/pinned/requirements.txt, and
scripts/check_all.sh runs it (issue #281). The packages here are made up, so the answers are the same on any machine."""
import importlib.util
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from serve.tests.api_harness import child_env

ROOT = Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location("check_python_env", ROOT / "scripts" / "check_python_env.py")
C = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(C)

PINS = "# exact versions\nalpha==1.2.0\nbeta-two==3.0  # with a comment\ngamma==0.9\nextra-one==4.1\nnowhere==5.0\n"
NEEDS = "# the API\nalpha[fast]>=1\n"
INSTALLED = {"alpha": "1.2.0", "beta-two": "3.0", "gamma": "0.9", "extra-one": "4.1", "nowhere": "5.0"}
REQUIRES = {"alpha": ["Beta_Two>=2", "extra-one>=4; extra == 'fast'", "gamma; extra == 'slow'", "nowhere; python_version < '3'"]}


@pytest.fixture()
def check(tmp_path, monkeypatch, capsys):
    """main() for these installed packages, as (exit code, what it printed)."""
    def run(installed, pins=PINS, needs=NEEDS):
        (tmp_path / "pinned").mkdir(exist_ok=True)
        (tmp_path / "pinned" / "requirements.txt").write_text(pins, encoding="utf-8")
        (tmp_path / "requirements.txt").write_text(needs, encoding="utf-8")
        monkeypatch.setattr(C, "CONSTRAINTS", tmp_path / "pinned" / "requirements.txt")
        monkeypatch.setattr(C, "REQUIREMENTS", tmp_path / "requirements.txt")

        def version(name):
            if name not in installed:
                raise C.metadata.PackageNotFoundError(name)
            return installed[name]

        def requires(name):
            version(name)
            return REQUIRES.get(name)
        monkeypatch.setattr(C.metadata, "version", version)
        monkeypatch.setattr(C.metadata, "requires", requires)
        code = C.main()
        return code, capsys.readouterr().out
    return run


def without(*names):
    return {name: version for name, version in INSTALLED.items() if name not in names}


def test_the_same_versions_pass(check):
    code, said = check(INSTALLED)
    assert code == 0 and said == "5 constraints: 5 match, 0 wrong, 0 not installed and not needed by the API\n"


@pytest.mark.parametrize("name, found", [("alpha", "1.2.1"), ("beta-two", "2.9"), ("gamma", "0.10"), ("nowhere", "5.0.post1")])
def test_another_version_fails_and_names_both(check, name, found):
    """gamma and nowhere are needed by nothing, and still have to match once they are installed."""
    code, said = check({**INSTALLED, name: found})
    assert code == 1 and f"MISMATCH {name}: {found} is installed, the constraint is {INSTALLED[name]}\n" in said
    assert said.endswith("5 constraints: 4 match, 1 wrong, 0 not installed and not needed by the API\n")


def test_the_same_version_written_in_another_way_passes(check):
    assert check({**INSTALLED, "beta-two": "3.0.0"})[0] == 0


def test_a_package_that_nothing_needs_may_be_missing_and_is_named(check):
    code, said = check(without("gamma", "nowhere"))
    assert code == 0 and "serve/requirements.txt doesn't need them: gamma, nowhere\n" in said and "MISMATCH" not in said
    assert said.endswith("5 constraints: 3 match, 0 wrong, 2 not installed and not needed by the API\n")


@pytest.mark.parametrize("name", ["alpha", "beta-two", "extra-one"])
def test_a_package_that_the_api_needs_may_not_be_missing(check, name):
    """alpha is in the requirements, beta-two is needed by alpha, and extra-one by the extra that is asked for."""
    code, said = check(without(name))
    assert code == 1 and f"MISMATCH {name}: not installed, but serve/requirements.txt needs it; the constraint is {INSTALLED[name]}\n" in said


def test_two_packages_that_need_each_other_end_the_search():
    loop = {"a": ["b"], "b": ["a[x]", "c; extra == 'x'"]}
    assert C.needed([C.Requirement("a")], lambda name: loop.get(name, [])) == {"a", "b"}


@pytest.mark.parametrize("line", ["alpha>=1.2", "alpha", "alpha==1.*", "alpha==1,<2"])
def test_a_constraint_that_is_no_exact_version_stops_the_check(check, line):
    with pytest.raises(ValueError, match="^pinned/requirements.txt: alpha.* is not an exact name==version"):
        check(INSTALLED, pins=f"{line}\n")


def test_an_empty_constraints_file_is_no_pass(check):
    with pytest.raises(ValueError, match="^pinned/requirements.txt has no version in it"):
        check(INSTALLED, pins="# nothing\n")


def test_it_reads_the_committed_files_and_the_real_packages():
    assert C.CONSTRAINTS == ROOT / "serve" / "pinned" / "requirements.txt"
    lines = [line for line in C.CONSTRAINTS.read_text(encoding="utf-8").splitlines() if "==" in line]
    assert len(C.read_pins(C.CONSTRAINTS)) == len(lines) > 0
    assert C.installed_version("packaging") and C.installed_version("no-such-package-zz") is None
    assert {"fastapi", "starlette", "pydantic"} <= C.needed(C.read_lines(C.REQUIREMENTS))


STUBS = {
    "python": '#!/bin/bash\necho "$*" >> "$CALLS"\n[ "$1" = -c ] && { cat "$VERSIONS"; exit 0; }\n'
              'case "$1" in *check_python_env.py) exit "$(cat "$ANSWER")" ;; esac\nexit 0\n',
    "npm": "#!/bin/bash\nexit 0\n",
    "npx": "#!/bin/bash\nexit 0\n",
}


@pytest.fixture()
def suite(tmp_path, allow_subprocess):
    """scripts/check_all.sh in a small clean repository, with a Python, an npm and an npx that only answer: (exit code,
    what it printed, which scripts the Python was asked to run)."""
    allow_subprocess(["bash", "git"])
    git, repo, bin_dir = shutil.which("git"), tmp_path / "repo", tmp_path / "bin"
    for folder in (repo / "scripts", repo / ".claude" / "hooks", repo / "mobile", repo / "convex", bin_dir, tmp_path / "model"):
        folder.mkdir(parents=True)
    shutil.copy(ROOT / "scripts" / "check_all.sh", repo / "scripts" / "check_all.sh")
    (repo / ".claude" / "hooks" / "selftest.sh").write_text("#!/bin/bash\nexit 0\n")
    (repo / ".claude" / "hooks" / "selftest.sh").chmod(0o755)
    for d in ("mobile", "convex"):
        (repo / d / "package.json").write_text("{}\n")
    for name, text in STUBS.items():
        (bin_dir / name).write_text(text)
        (bin_dir / name).chmod(0o755)
    for args in (["init", "-q"], ["add", "-A"], ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "one"]):
        subprocess.run([git, "-C", str(repo), *args], check=True, capture_output=True)
    versions, answer, calls = tmp_path / "versions", tmp_path / "answer", tmp_path / "calls"

    def run(installed, code=0):
        versions.write_text(installed)
        answer.write_text(str(code))
        calls.write_text("")
        env = child_env(PATH=f"{bin_dir}:{os.environ['PATH']}", CHECK_ALL_LOCKED="1", PYTHON=str(bin_dir / "python"), VERSIONS=str(versions),
                        ANSWER=str(answer), CALLS=str(calls), MODEL_ARTIFACT_DIR=str(tmp_path / "model"))
        done = subprocess.run(["/bin/bash", str(repo / "scripts" / "check_all.sh")], cwd=repo, env=env, capture_output=True, text=True,
                              timeout=120)
        return done.returncode, done.stdout, [line for line in calls.read_text().splitlines() if not line.startswith("-c")]
    return run


def test_the_suite_fails_when_a_version_differs(suite):
    code, said, asked = suite("alpha 1", code=1)
    assert code == 1 and "python_env   FAIL" in said and said.endswith("RESULT: FAIL\n")
    assert "scripts/check_python_env.py" in asked


def test_a_changed_environment_is_not_hidden_by_a_pass_from_before(suite):
    code, said, asked = suite("alpha 1")
    assert code == 0 and "python_env   PASS" in said and said.endswith("RESULT: PASS\n") and "scripts/check_python_env.py" in asked
    code, said, asked = suite("alpha 1")
    assert code == 0 and said.endswith("RESULT: PASS (cached)\n") and asked == []
    code, said, asked = suite("alpha 2", code=1)
    assert code == 1 and said.endswith("RESULT: FAIL\n") and "scripts/check_python_env.py" in asked
