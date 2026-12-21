"""Fails when a tracked text file names an account's home directory, so a path that works on one machine does not
reach a public clone. The files come from git ls-files over an explicit include list; data, artifacts and reports
are never listed or read. A file is skipped if it holds a NUL byte. ALLOWED maps the exact repo-relative path of each
file kept byte-for-byte on purpose (evidence, and a proposal awaiting a decision) to the reason; a path is matched whole,
never as a substring."""
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
INCLUDE = (
    "scripts", "serve", "eval", "convex", "contracts", "docs", "mobile", ".github", "ml",
    "*.md", ":!data", ":!artifacts", ":!reports", ":!mobile/node_modules",
)
KEPT = "evidence kept byte for byte"
PROPOSAL = ("Dhruv's governance proposal, kept byte for byte until he applies or deletes it "
            "(public-readiness item 2)")
ALLOWED = {
    "docs/evidence/v2/foundation/metro.txt": KEPT,
    "docs/evidence/gate-b6e8db6-9083088/code-review.md": KEPT,
    "docs/evidence/gate-b6e8db6-9083088/security-review.md": KEPT,
    "docs/evidence/a11y/review-4768cc8/report.md": KEPT,
    "docs/proposals/claude-config-v2.md": PROPOSAL,
    "docs/proposals/claude-config-v2.patch": PROPOSAL,
}
HOME = re.compile("/" + "Users/[^/\\s]+/|/" + "home/[^/\\s]+/|[A-Za-z]:" + "\\\\Users\\\\", re.IGNORECASE)


def _tracked():
    out = subprocess.run(["git", "ls-files", "-z", "--", *INCLUDE], cwd=ROOT, check=True,
                         capture_output=True).stdout
    return sorted(p for p in out.decode("utf-8").split("\0") if p)


def _offences(paths, root=ROOT):
    found = []
    for rel in paths:
        if rel in ALLOWED:
            continue
        path = root / rel
        if not path.is_file():
            continue
        data = path.read_bytes()
        if b"\0" in data:
            continue
        for n, line in enumerate(data.decode("utf-8", errors="replace").splitlines(), 1):
            if HOME.search(line):
                found.append(f"{rel}:{n}")
    return found


def test_no_tracked_text_file_names_a_home_directory(allow_subprocess):
    allow_subprocess(["git"])
    assert _offences(_tracked()) == []


def test_every_allowed_path_is_tracked_and_scanned(allow_subprocess):
    allow_subprocess(["git"])
    assert set(ALLOWED) <= set(_tracked())


def test_the_allowlist_matches_whole_paths_only(tmp_path):
    bad = "/" + "Users/someone/x\n"
    for rel in ("docs/evidence/v2/foundation/metro.txt", "other/metro.txt", "docs/evidence/v2/foundation/metro.txt.bak"):
        (tmp_path / rel).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / rel).write_text(bad)
    found = _offences(sorted(("docs/evidence/v2/foundation/metro.txt", "other/metro.txt",
                              "docs/evidence/v2/foundation/metro.txt.bak")), tmp_path)
    assert found == ["docs/evidence/v2/foundation/metro.txt.bak:1", "other/metro.txt:1"]
