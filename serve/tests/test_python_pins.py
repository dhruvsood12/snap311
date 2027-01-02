"""CI installs the Python packages the API ships with (#265, #266).

serve/pinned/requirements.txt holds one exact pin for every package that serve, eval and scripts requirements.txt pull
in, read from the Mac venv the API runs from. These tests read only the files, never the installed packages, so they
give the same answer on any machine:

- the pins are in a file called requirements.txt: GitHub's dependency alerts didn't read serve/constraints.txt (#281);
- every constraints line is a plain name==version, canonical, sorted and unique;
- every line of the three requirements files has a constraint, and the constrained version satisfies that line, so a
  pin in a requirements file can't drift from the constraints;
- anthropic and its HTTP stack (httpx2, httpcore2) are pinned exactly in serve and eval requirements.txt;
- every uv pip install in .github/workflows/ci.yml that reads a requirements file also reads the constraints, only
  reads requirements files checked here, and any package it names on the command line is constrained."""
import re
import shlex
from pathlib import Path

import pytest
from packaging.requirements import Requirement
from packaging.utils import canonicalize_name

ROOT = Path(__file__).resolve().parents[2]
CONSTRAINTS = "serve/pinned/requirements.txt"
REQUIREMENTS = ("serve/requirements.txt", "eval/requirements.txt", "scripts/requirements.txt")
SDK_PINNED_IN = ("serve/requirements.txt", "eval/requirements.txt")
SDK_STACK = ("anthropic", "httpx2", "httpcore2")
WORKFLOW = ".github/workflows/ci.yml"
VALUE_FLAGS = {"-r", "--requirement", "-c", "--constraint", "--constraints", "-p", "--python"}


def entries(rel):
    """(line number, text) for each line of a requirements-style file that is not blank or a comment."""
    out = []
    for number, raw in enumerate((ROOT / rel).read_text(encoding="utf-8").splitlines(), 1):
        text = re.split(r"(^|\s)#", raw, maxsplit=1)[0].strip()
        if text:
            out.append((number, text))
    return out


def constraint_pins():
    pins = {}
    for number, text in entries(CONSTRAINTS):
        req = Requirement(text)
        clauses = list(req.specifier)
        assert not req.extras and req.marker is None and req.url is None, f"{CONSTRAINTS}:{number}: {text}"
        assert len(clauses) == 1 and clauses[0].operator == "==" and "*" not in clauses[0].version, (
            f"{CONSTRAINTS}:{number}: {text} is not an exact name==version pin")
        assert req.name == canonicalize_name(req.name), f"{CONSTRAINTS}:{number}: write {canonicalize_name(req.name)}"
        assert req.name not in pins, f"{CONSTRAINTS}:{number}: {req.name} is pinned twice"
        pins[req.name] = clauses[0].version
    return pins


def requirement_lines():
    out = []
    for rel in REQUIREMENTS:
        for number, text in entries(rel):
            out.append(pytest.param(rel, number, text, id=f"{rel}:{number}"))
    return out


def install_commands():
    """The words after `pip install` on each line of the CI workflow that installs Python packages."""
    out = []
    for number, line in enumerate((ROOT / WORKFLOW).read_text(encoding="utf-8").splitlines(), 1):
        found = re.search(r"\bpip install\b(.*)$", line)
        if found:
            out.append((number, shlex.split(found.group(1))))
    return out


def split_install(words):
    """(requirement files, constraint files, packages named on the command line) of one pip install."""
    files, constraints, named = [], [], []
    into = {"-r": files, "--requirement": files, "-c": constraints, "--constraint": constraints,
            "--constraints": constraints}
    pending = None
    for word in words:
        if pending:
            into.get(pending, []).append(word)
            pending = None
        elif word in VALUE_FLAGS:
            pending = word
        elif not word.startswith("-"):
            named.append(word)
    return files, constraints, named


def test_the_pins_are_in_a_file_that_github_reads():
    assert Path(CONSTRAINTS).name == "requirements.txt" and (ROOT / CONSTRAINTS).is_file()
    assert not (ROOT / "serve" / "constraints.txt").exists(), "the pins moved to " + CONSTRAINTS


def test_constraints_are_sorted_exact_pins():
    pins = constraint_pins()
    assert list(pins) == sorted(pins), f"{CONSTRAINTS} must be sorted by name"
    assert set(SDK_STACK) <= set(pins), f"{CONSTRAINTS} must pin {', '.join(SDK_STACK)}"


@pytest.mark.parametrize("rel, number, text", requirement_lines())
def test_each_requirement_is_constrained_to_a_version_it_allows(rel, number, text):
    assert not text.startswith("-"), f"{rel}:{number}: {text}: this test reads plain requirement lines only"
    req = Requirement(text)
    pins = constraint_pins()
    name = canonicalize_name(req.name)
    assert name in pins, f"{rel}:{number}: {text} has no pin in {CONSTRAINTS}, so CI would resolve it freely"
    assert req.specifier.contains(pins[name], prereleases=True), (
        f"{rel}:{number}: {text} does not allow {name}=={pins[name]} from {CONSTRAINTS}")


@pytest.mark.parametrize("rel", SDK_PINNED_IN)
@pytest.mark.parametrize("package", SDK_STACK)
def test_sdk_and_http_stack_are_pinned_exactly(rel, package):
    pins = constraint_pins()
    parsed = [(number, Requirement(text)) for number, text in entries(rel) if not text.startswith("-")]
    lines = [(number, req) for number, req in parsed if canonicalize_name(req.name) == package]
    assert len(lines) == 1, f"{rel} must name {package} exactly once"
    number, req = lines[0]
    assert str(req.specifier) == f"=={pins[package]}", (
        f"{rel}:{number}: {req} must be {package}=={pins[package]}, the version in {CONSTRAINTS}")


def test_ci_installs_every_requirements_file_with_the_constraints():
    pins = constraint_pins()
    seen = set()
    for number, words in install_commands():
        files, constraints, named = split_install(words)
        if not files:
            continue
        assert CONSTRAINTS in constraints, f"{WORKFLOW}:{number}: installs {files} without -c {CONSTRAINTS}"
        for rel in files:
            assert rel in REQUIREMENTS, f"{WORKFLOW}:{number}: {rel} is not one of the files this test checks"
            seen.add(rel)
        for spec in named:
            name = canonicalize_name(Requirement(spec).name)
            assert name in pins, f"{WORKFLOW}:{number}: {spec} has no pin in {CONSTRAINTS}"
    assert seen == set(REQUIREMENTS), f"{WORKFLOW} installs {sorted(seen)}; expected {sorted(REQUIREMENTS)}"
