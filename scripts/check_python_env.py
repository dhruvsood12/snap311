#!/usr/bin/env python3
"""Compare the packages installed for this Python with the exact versions in serve/pinned/requirements.txt.

    python3 scripts/check_python_env.py

Read-only, and no network. scripts/check_all.sh runs it with the Python of its pytest step (issue #281): CI installs
those versions, so a package that somebody upgraded here only would let the two drift apart.

- A package with another version than the constraint fails.
- A package that isn't installed is named and fails nothing, since the constraints also cover the evaluation and the data
  scripts, which not every machine has. It fails when serve/requirements.txt needs it, directly or through another
  installed package.
- An installed package that has no constraint (torch, the model stack) isn't looked at."""
from __future__ import annotations

import re
import sys
from collections.abc import Callable, Iterable
from importlib import metadata
from pathlib import Path

from packaging.requirements import Requirement
from packaging.utils import canonicalize_name
from packaging.version import Version

ROOT = Path(__file__).resolve().parent.parent
CONSTRAINTS = ROOT / "serve" / "pinned" / "requirements.txt"
REQUIREMENTS = ROOT / "serve" / "requirements.txt"


def read_lines(path: Path) -> list[Requirement]:
    """One requirement for each line that is no blank and no comment."""
    texts = [re.split(r"(?:^|\s)#", line, maxsplit=1)[0].strip() for line in path.read_text(encoding="utf-8").splitlines()]
    return [Requirement(text) for text in texts if text]


def read_pins(path: Path) -> dict[str, str]:
    """{name: version} from lines like "anthropic==2.3.0", or ValueError for any other line and for an empty file."""
    pins, where = {}, f"{path.parent.name}/{path.name}"
    for req in read_lines(path):
        clauses = list(req.specifier)
        if len(clauses) != 1 or clauses[0].operator != "==" or "*" in clauses[0].version:
            raise ValueError(f"{where}: {req} is not an exact name==version")
        pins[canonicalize_name(req.name)] = clauses[0].version
    if not pins:
        raise ValueError(f"{where} has no version in it")
    return pins


def installed_version(name: str) -> str | None:
    try:
        return metadata.version(name)
    except metadata.PackageNotFoundError:
        return None


def installed_requires(name: str) -> list[str]:
    try:
        return metadata.requires(name) or []
    except metadata.PackageNotFoundError:
        return []


def needed(roots: Iterable[Requirement], requires: Callable[[str], list[str]] = installed_requires) -> set[str]:
    """The names roots need, and everything those need in turn on this machine, as the installed packages say."""
    seen: set[tuple[str, str]] = set()
    todo = [(req, "") for req in roots]
    while todo:
        req, extra = todo.pop()
        if req.marker is not None and not req.marker.evaluate({"extra": extra}):
            continue
        name = canonicalize_name(req.name)
        for wanted in ("", *sorted(req.extras)):
            if (name, wanted) not in seen:
                seen.add((name, wanted))
                todo += [(Requirement(line), wanted) for line in requires(name)]
    return {name for name, _ in seen}


def compare(pins: dict[str, str], must: set[str],
            version: Callable[[str], str | None] = installed_version) -> tuple[list[str], list[str], list[str]]:
    """(what is wrong, one line each; the packages that aren't installed and needn't be; the packages that match)."""
    wrong, absent, same = [], [], []
    for name, pin in sorted(pins.items()):
        found = version(name)
        if found is None and name in must:
            wrong.append(f"{name}: not installed, but serve/requirements.txt needs it; the constraint is {pin}")
        elif found is None:
            absent.append(name)
        elif Version(found) != Version(pin):
            wrong.append(f"{name}: {found} is installed, the constraint is {pin}")
        else:
            same.append(name)
    return wrong, absent, same


def main() -> int:
    pins = read_pins(CONSTRAINTS)
    wrong, absent, same = compare(pins, needed(read_lines(REQUIREMENTS)))
    if absent:
        print(f"not installed here, and serve/requirements.txt doesn't need them: {', '.join(absent)}")
    for line in wrong:
        print(f"MISMATCH {line}")
    if wrong:
        print("CI installs the versions in serve/pinned/requirements.txt. Install those here, or change them there in a pull request.")
    print(f"{len(pins)} constraints: {len(same)} match, {len(wrong)} wrong, {len(absent)} not installed and not needed by the API")
    return 1 if wrong else 0


if __name__ == "__main__":
    sys.exit(main())
