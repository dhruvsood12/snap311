"""Offline check of the links in the repo's Markdown. Exit code 1 on any broken link.

Every tracked .md file outside SKIPPED_SOURCES is read. In each one, every relative link and image path has to name a
tracked file or folder, and every #anchor has to exist in the page it points at:

  - Markdown links and images, reference definitions, and the href, src and srcset attributes of inline HTML;
  - an anchor into a Markdown file is a heading's GitHub anchor or an HTML id or name; one into a folder is looked up
    in that folder's README.md; one into any other file has to be a line number that exists, such as #L20 or #L20-L31;
  - a path starts at the linking file's folder, or at the repo root when it starts with "/".

A path is matched against git ls-files, never the disk, so an untracked file or the wrong letter case is a broken link
here as it is on GitHub. Code blocks, code spans and HTML comments are not read. External URLs are not checked, and
nothing here uses the network.

docs/archive/ and docs/evidence/ are skipped as sources, because those pages are kept as they were written. data/ is
skipped too, because it holds the frozen splits. All three can still be link targets.

Usage: python3 scripts/check_links.py
"""
import html
import posixpath
import re
import subprocess
import sys
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SKIPPED_SOURCES = ("docs/archive/", "docs/evidence/", "data/")
FENCE = re.compile(r"^ {0,3}(?:>\s?|[-*+]\s+|\d+[.)]\s+|\s)*(`{3,}|~{3,})(.*)$")
COMMENT = re.compile(r"<!--.*?-->", re.S)
NEW_BLOCK = r"\n[ \t]*(?:\n|[-*+>|#]|\d+[.)]\s)"
CODE_SPAN = re.compile(rf"(?<!`)(`+)(?!`)((?:(?!{NEW_BLOCK}).)+?)(?<!`)\1(?!`)", re.S)
INLINE = re.compile(r"\]\(\s*(?:<([^<>\n]*)>|((?:[^\s()\\]|\\.|\((?:[^\s()\\]|\\.)*\))*))")
REFERENCE = re.compile(r"^ {0,3}\[(?!\^)[^\]\n]+\]:\s*(?:<([^<>\n]*)>|(\S+))", re.M)
ATTRIBUTE = re.compile(r"""\b(href|src|srcset)\s*=\s*(?:"([^"]*)"|'([^']*)')""", re.I)
HTML_ID = re.compile(r"""<[a-z][^>]*?\s(?:id|name)\s*=\s*(?:"([^"]+)"|'([^']+)')""", re.I)
EXTERNAL = re.compile(r"^(?:[a-z][a-z0-9+.-]*:|//)", re.I)
ATX = re.compile(r"^ {0,3}#{1,6}(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$")
SETEXT = re.compile(r"^ {0,3}(?:=+|-+)[ \t]*$")
NOT_A_PARAGRAPH = re.compile(r"^\s*(?:$|[-*+>|]|\d+[.)]\s)")
LINE_ANCHOR = re.compile(r"^L(\d+)(?:C\d+)?(?:-L(\d+)(?:C\d+)?)?$")


def blank(text):
    return re.sub(r"[^\n]", " ", text)


def without_fences(text):
    out = []
    fence = None
    for line in text.split("\n"):
        m = FENCE.match(line)
        if fence is None and m and not (m[1][0] == "`" and "`" in m[2]):
            fence = m[1]
            out.append("")
        elif fence is not None:
            if m and m[1][0] == fence[0] and len(m[1]) >= len(fence) and not m[2].strip():
                fence = None
            out.append("")
        else:
            out.append(line)
    return "\n".join(out)


def prose(text):
    text = COMMENT.sub(lambda m: blank(m[0]), without_fences(text))
    return CODE_SPAN.sub(lambda m: blank(m[0]), text)


def links(text):
    """(line number, target) for each link in a Markdown text, in order."""
    text = prose(text)
    found = []
    for pattern in (INLINE, REFERENCE):
        for m in pattern.finditer(text):
            target = m[1] if m[1] is not None else re.sub(r"\\(.)", r"\1", m[2])
            found.append((m.start(), target))
    for m in ATTRIBUTE.finditer(text):
        value = html.unescape(m[2] if m[2] is not None else m[3])
        targets = [part.split()[0] for part in value.split(",") if part.strip()] if m[1].lower() == "srcset" else [value]
        found.extend((m.start(), target) for target in targets)
    return [(text.count("\n", 0, at) + 1, target.strip()) for at, target in sorted(found)]


def slug(heading):
    """The anchor GitHub gives a heading, before any -1 or -2 for a repeat."""
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", heading)
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = html.unescape(re.sub(r"</?[a-z][^>]*>", "", text, flags=re.I))
    parts = re.split(r"(`[^`]*`)", text)
    parts[::2] = [re.sub(r"(?<!\w)(_{1,3})(?=\S)(.+?)(?<=\S)\1(?!\w)", r"\2", part) for part in parts[::2]]
    text = "".join(parts)
    return re.sub(r"[^\w\- ]", "", text.strip().lower()).replace(" ", "-")


def anchors(text):
    """Every anchor a Markdown page has: its headings, numbered when they repeat, and its HTML ids and names."""
    lines = without_fences(COMMENT.sub(lambda m: blank(m[0]), text)).split("\n")
    headings = []
    for i, line in enumerate(lines):
        m = ATX.match(line)
        if m:
            headings.append(m[1] or "")
        elif i and SETEXT.match(line) and not NOT_A_PARAGRAPH.match(lines[i - 1]) and not ATX.match(lines[i - 1]):
            headings.append(lines[i - 1])
    found = set()
    seen = {}
    for heading in headings:
        base = name = slug(heading)
        while name in found:
            seen[base] = seen.get(base, 0) + 1
            name = f"{base}-{seen[base]}"
        found.add(name)
    found.update(m[1] or m[2] for m in HTML_ID.finditer(prose(text)))
    return found


def folders(files):
    out = {""}
    for rel in files:
        while "/" in rel:
            rel = rel.rsplit("/", 1)[0]
            out.add(rel)
    return out


def problem(source, target, files, dirs, read):
    """Why target, a link in the page source, is broken, or None when it is not."""
    path, _, fragment = target.partition("#")
    path = urllib.parse.unquote(path.partition("?")[0])
    fragment = urllib.parse.unquote(fragment)
    if not path:
        rel = source
    else:
        start = "" if path.startswith("/") else posixpath.dirname(source)
        rel = posixpath.normpath(posixpath.join(start, path.lstrip("/")) or ".")
        rel = "" if rel == "." else rel
        if rel == ".." or rel.startswith("../"):
            return "leaves the repository"
        if rel not in files and rel not in dirs or path.endswith("/") and rel not in dirs:
            return "no such tracked file or folder"
    if not fragment:
        return None
    if rel in dirs:
        rel = posixpath.join(rel, "README.md")
        if rel not in files:
            return "an anchor into a folder with no README.md"
    lines = LINE_ANCHOR.match(fragment)
    if lines:
        last = max(int(n) for n in lines.groups() if n)
        return None if 1 <= int(lines[1]) and last <= len(read(rel).splitlines()) else "no such line"
    if not rel.lower().endswith(".md"):
        return "an anchor that is not a line number, into a file that is not Markdown"
    return None if fragment in anchors(read(rel)) else "no such anchor"


def tracked(root=ROOT):
    out = subprocess.run(["git", "ls-files", "-z"], cwd=root, capture_output=True, check=True).stdout
    return sorted(p for p in out.decode("utf-8").split("\0") if p)


def check(files, root=ROOT):
    """(pages read, links checked, broken links as "page:line: target: reason") over the tracked paths given."""
    files = set(files)
    dirs = folders(files)
    texts = {}

    def read(rel):
        if rel not in texts:
            texts[rel] = (Path(root) / rel).read_text(encoding="utf-8", errors="replace")
        return texts[rel]

    pages = [p for p in sorted(files) if p.lower().endswith(".md") and not p.startswith(SKIPPED_SOURCES)]
    pages = [p for p in pages if (Path(root) / p).is_file()]
    checked = 0
    broken = []
    for page in pages:
        for line, target in links(read(page)):
            if EXTERNAL.match(target):
                continue
            checked += 1
            reason = "an empty link" if not target else problem(page, target, files, dirs, read)
            if reason:
                broken.append(f"{page}:{line}: {target}: {reason}")
    return pages, checked, broken


def main():
    pages, checked, broken = check(tracked())
    for line in broken:
        print("FAIL", line)
    print(f"checked {checked} relative links in {len(pages)} Markdown files, {len(broken)} broken")
    return 1 if broken else 0


if __name__ == "__main__":
    sys.exit(main())
