"""Check that every web address in the V2 drafts (docs/evidence/v2/drafts) still answers.

Each address gets a HEAD request through curl, and a GET as well where HEAD gets no 2xx or 3xx status.

Without --run it says what it would do and sends nothing. With --run it needs --out, the file to write the result to.
The committed result is docs/evidence/v2/filing_links_check.json, and it changes only if --out names it.

Run from the repo root:
  python3 scripts/check_filing_links.py
  python3 scripts/check_filing_links.py --run --out <file>
"""
import argparse
import concurrent.futures as cf
import datetime
import json
import os
import pathlib
import subprocess

ROOT = pathlib.Path(__file__).resolve().parent.parent
DRAFTS = ROOT / "docs" / "evidence" / "v2" / "drafts"
URL_KEYS = ("web_url", "found_on", "tried_url", "app_url", "csr_url", "chp_url")


def collect(node, path, acc):
    if isinstance(node, dict):
        for k, v in node.items():
            if k in URL_KEYS and isinstance(v, str) and v.startswith("http"):
                acc.setdefault(v, []).append(path + "." + k)
            else:
                collect(v, path + "." + k, acc)
    elif isinstance(node, list):
        for i, v in enumerate(node):
            collect(v, path + "[%d]" % i, acc)


def run_curl(url, head):
    flag = "-sI" if head else "-s"
    cmd = [
        "curl", flag, "-L", "--max-time", "15", "-A", "snap311-v2-research",
        "-o", "/dev/null", "-w", "%{http_code} %{url_effective}", url,
    ]
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
        code, _, final = p.stdout.strip().partition(" ")
        return int(code or 0), final, p.returncode
    except Exception:
        return 0, "", -1


def check(url):
    code, final, rc = run_curl(url, True)
    out = {"url": url, "head_status": code, "final_status": code, "final_url": final, "curl_exit": rc, "method": "HEAD"}
    if not 200 <= code < 400:
        gcode, gfinal, grc = run_curl(url, False)
        out["get_status"] = gcode
        if 200 <= gcode < 400:
            out.update(final_status=gcode, final_url=gfinal, curl_exit=grc, method="GET")
    return out


def can_write(out):
    """Whether out can be written, told without touching it: by out itself or, if it isn't there yet, by the nearest
    thing above it that is."""
    near = next(p for p in (out, *out.parents) if os.path.lexists(p))
    return os.access(near, os.W_OK) if near == out else os.path.isdir(near) and os.access(near, os.W_OK | os.X_OK)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter,
                                 allow_abbrev=False)
    ap.add_argument("--run", action="store_true", help="send the requests; without it nothing is sent")
    ap.add_argument("--out", type=pathlib.Path, help="the JSON file to write the result to; --run needs it")
    args = ap.parse_args()
    if args.run and args.out is None:
        ap.error("--run needs --out, the file to write the result to")
    if args.run and os.path.isdir(args.out):
        ap.error(f"--out {args.out} is a folder, not a file to write the result to")
    if args.run and not can_write(args.out):
        ap.error(f"--out {args.out} can't be written, so nothing was sent")
    acc = {}
    for f in sorted(DRAFTS.glob("*.json")):
        collect(json.loads(f.read_text()), f.name, acc)
    urls = sorted(acc)
    if not args.run:
        print(f"Nothing was sent. With --run, this sends a HEAD request to each of the {len(urls)} addresses in "
              f"{DRAFTS}, and a GET as well where HEAD fails. It writes the result to "
              f"{args.out or 'the file named with --out'}.")
        return
    with cf.ThreadPoolExecutor(6) as ex:
        results = list(ex.map(check, urls))
    for r in results:
        r["used_in"] = acc[r["url"]][:3]
        r["ok"] = 200 <= r["final_status"] < 400
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps({
        "checked_on": datetime.date.today().isoformat(),
        "user_agent": "snap311-v2-research",
        "total": len(results),
        "ok": sum(r["ok"] for r in results),
        "results": results,
    }, indent=1))
    print(len(results), "urls,", sum(r["ok"] for r in results), "ok")


if __name__ == "__main__":
    main()
