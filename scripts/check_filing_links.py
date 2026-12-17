import concurrent.futures as cf
import datetime
import json
import pathlib
import subprocess

ROOT = pathlib.Path(__file__).resolve().parent.parent
DRAFTS = ROOT / "docs" / "evidence" / "v2" / "drafts"
OUT = ROOT / "docs" / "evidence" / "v2" / "filing_links_check.json"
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


def main():
    acc = {}
    for f in sorted(DRAFTS.glob("*.json")):
        collect(json.loads(f.read_text()), f.name, acc)
    urls = sorted(acc)
    with cf.ThreadPoolExecutor(6) as ex:
        results = list(ex.map(check, urls))
    for r in results:
        r["used_in"] = acc[r["url"]][:3]
        r["ok"] = 200 <= r["final_status"] < 400
    OUT.write_text(json.dumps({
        "checked_on": datetime.date.today().isoformat(),
        "user_agent": "snap311-v2-research",
        "total": len(results),
        "ok": sum(r["ok"] for r in results),
        "results": results,
    }, indent=1))
    print(len(results), "urls,", sum(r["ok"] for r in results), "ok")


if __name__ == "__main__":
    main()
