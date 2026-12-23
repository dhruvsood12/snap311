"""scripts/check_links.py: every relative link, image path and #anchor in the tracked Markdown resolves.

The first test runs the checker over this repo, so CI's guards job fails on a broken link. The others plant links in a
small tree and check that each kind of broken link is reported, with its page and line, and that a good one is not."""
import importlib.util
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location("check_links", ROOT / "scripts" / "check_links.py")
check_links = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(check_links)

GUIDE = """# Guide

## Run it
## Run it
### The `app.py` file: what_it_does, and _why_
Setext heading
--------------
<a id="by-hand"></a>
"""


def tree(tmp_path, page, name="docs/PAGE.md"):
    files = {
        name: page,
        "README.md": "# Top\n",
        "docs/GUIDE.md": GUIDE,
        "docs/media/shot one.png": "x",
        "serve/app.py": "a\nb\nc\n",
        "serve/README.md": "# Serve\n",
        "docs/archive/OLD.md": "[gone](nowhere.md)\n",
        "docs/evidence/run/notes.md": "[gone](nowhere.md)\n",
        "data/NOTES.md": "[gone](nowhere.md)\n",
    }
    for rel, text in files.items():
        (tmp_path / rel).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / rel).write_text(text, encoding="utf-8")
    return check_links.check(files, tmp_path)


def test_every_link_in_the_repo_resolves(allow_subprocess):
    allow_subprocess(["git"])
    pages, checked, broken = check_links.check(check_links.tracked())
    assert broken == []
    assert "README.md" in pages and checked > 0
    assert not [p for p in pages if p.startswith(("docs/archive/", "docs/evidence/", "data/"))]


@pytest.mark.parametrize("link", [
    "[a](GUIDE.md)",
    "[a](./GUIDE.md#run-it)",
    "[a](GUIDE.md#run-it-1)",
    "[a](GUIDE.md#the-apppy-file-what_it_does-and-why)",
    "[a](GUIDE.md#setext-heading)",
    "[a](GUIDE.md#by-hand)",
    "[a](/docs/GUIDE.md)",
    "[a](../serve/)",
    "[a](../serve#serve)",
    "[a](../serve/app.py#L2)",
    "[a](../serve/app.py#L1-L3)",
    "[a](../serve/app.py?plain=1#L3)",
    "[a](..)",
    "[a](#here)\n\n# Here",
    "![shot](media/shot%20one.png)",
    "![shot](<media/shot one.png> \"A title\")",
    "[![shot](media/shot%20one.png)](GUIDE.md)",
    "<img src=\"media/shot%20one.png\" srcset='media/shot%20one.png 2x'>",
    "[a][ref]\n\n[ref]: GUIDE.md#run-it",
    "[a](https://example.invalid/nowhere.md#nothing) [b](mailto:x@example.invalid) <img src=\"//example.invalid/x.png\">",
    "`[a](nowhere.md)`",
    "```\n[a](nowhere.md)\n```",
    "- ```text\n  [a](nowhere.md)\n  ```",
    "1. one\n\n   - two\n\n     ```\n     [a](nowhere.md)\n     ```",
    "> ```\n> [a](nowhere.md)\n> ```",
    "```\n<!--\n```\n\n[a](GUIDE.md)\n\n```\n[a](nowhere.md) -->\n```",
    "<!--\n[a](nowhere.md)\n```\n[a](nowhere.md)\n-->",
    "<!-- [a](nowhere.md) -->",
])
def test_a_good_link_and_a_link_that_is_only_an_example_pass(tmp_path, link):
    assert tree(tmp_path, link)[2] == []


@pytest.mark.parametrize("link,target,reason", [
    ("[a](nowhere.md)", "nowhere.md", "no such tracked file or folder"),
    ("[a](guide.md)", "guide.md", "no such tracked file or folder"),
    ("[a](GUIDE.md/)", "GUIDE.md/", "no such tracked file or folder"),
    ("[a](/GUIDE.md)", "/GUIDE.md", "no such tracked file or folder"),
    ("[a](GUIDE.md#run-it-2)", "GUIDE.md#run-it-2", "no such anchor"),
    ("[a](GUIDE.md#Run-it)", "GUIDE.md#Run-it", "no such anchor"),
    ("[a](#nowhere)", "#nowhere", "no such anchor"),
    ("[a](../serve#nowhere)", "../serve#nowhere", "no such anchor"),
    ("[a](media#shots)", "media#shots", "an anchor into a folder with no README.md"),
    ("[a](../serve/app.py#L4)", "../serve/app.py#L4", "no such line"),
    ("[a](../serve/app.py#main)", "../serve/app.py#main",
     "an anchor that is not a line number, into a file that is not Markdown"),
    ("[a](../../issues)", "../../issues", "leaves the repository"),
    ("![shot](media/gone.png)", "media/gone.png", "no such tracked file or folder"),
    ("[![shot](media/gone.png)](GUIDE.md)", "media/gone.png", "no such tracked file or folder"),
    ("<img src=\"media/gone.png\">", "media/gone.png", "no such tracked file or folder"),
    ("<source srcset=\"media/shot%20one.png 1x, media/gone.png 2x\">", "media/gone.png",
     "no such tracked file or folder"),
    ("<a href='nowhere.md'>a</a>", "nowhere.md", "no such tracked file or folder"),
    ("[a][ref]\n[ref]: nowhere.md", "nowhere.md", "no such tracked file or folder"),
    ("a stray ` here\n\n[a](nowhere.md) and ` there", "nowhere.md", "no such tracked file or folder"),
    ("```\ncode\n```\n[a](nowhere.md)", "nowhere.md", "no such tracked file or folder"),
    ("<!--\n```\n-->\n[a](nowhere.md)", "nowhere.md", "no such tracked file or folder"),
    ("<!-- one\n~~~ two --> text\n\n[a](nowhere.md)", "nowhere.md", "no such tracked file or folder"),
    ("    ```\n\n[a](nowhere.md)", "nowhere.md", "no such tracked file or folder"),
    ("- item\n\n      ```\n\n[a](nowhere.md)", "nowhere.md", "no such tracked file or folder"),
    ("```\ncode\n    ```\n```\n[a](nowhere.md)", "nowhere.md", "no such tracked file or folder"),
    ("[a]()", "", "an empty link"),
])
def test_a_planted_broken_link_is_reported_with_its_page_and_line(tmp_path, link, target, reason):
    before = ("Intro.\n\n" + link).split(target if target else link)[0]
    line = before.count("\n") + 1
    assert tree(tmp_path, "Intro.\n\n" + link)[2] == [f"docs/PAGE.md:{line}: {target}: {reason}"]


def test_an_untracked_file_on_disk_is_a_broken_link(tmp_path):
    (tmp_path / "docs").mkdir()
    (tmp_path / "docs" / "LOCAL.md").write_text("# Local\n", encoding="utf-8")
    assert tree(tmp_path, "[a](LOCAL.md)")[2] == ["docs/PAGE.md:1: LOCAL.md: no such tracked file or folder"]


def test_the_archive_evidence_and_data_pages_are_targets_and_not_sources(tmp_path):
    pages, checked, broken = tree(tmp_path, "[a](archive/OLD.md) [b](evidence/run/notes.md) [c](../data/NOTES.md)")
    assert (pages, checked, broken) == (["README.md", "docs/GUIDE.md", "docs/PAGE.md", "serve/README.md"], 3, [])


@pytest.mark.parametrize("page,code", [("[a](GUIDE.md)", 0), ("[a](nowhere.md)", 1)])
def test_the_exit_code_says_whether_a_link_is_broken(tmp_path, monkeypatch, capsys, page, code):
    result = tree(tmp_path, page)
    monkeypatch.setattr(check_links, "tracked", lambda: [])
    monkeypatch.setattr(check_links, "check", lambda files: result)
    assert check_links.main() == code
    assert capsys.readouterr().out.splitlines()[-1] == f"checked 1 relative links in 4 Markdown files, {code} broken"
