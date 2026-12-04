# Whole-code security review of serve/ and convex/, Dec 3 2026

**Method.** This review follows the `/security-review` method over all of the code, not a diff:
- One finder agent read every non-test file in `serve/` and `convex/functions/`, plus the `ml/` code reachable from `/classify`. It traced each untrusted input to its sinks.
- It reported only issues it judged more than 80% likely to be exploitable, under the method's hard exclusions.
- A false-positive filter would score each finding from 1 to 10 and keep 8 or more. The finder reported no findings, so there was nothing to filter.

**Outcome.**
- No finding at confidence 8 or more.
- Two observations below the bar were fixed anyway:
  - EPS uploads could reach Ghostscript through Pillow. Fixed in #58 (`2b6a9c7`).
  - `reports:save` accepted NaN and Infinity. Fixed in #59.
- The `serve/README.md` wording on per-IP keys was corrected in the PR that adds this file.
- The global per-mutation Convex write limits are left as they are, by design, for the demo deployment.
- The #59 review raised one more point, below the bar at 4/10: `city_open_nearby` has no upper bound, so a direct caller can store a huge count. It is left open and recorded in `docs/STATUS.md`.

The finder's write-up follows unchanged.

---

## Finder's write-up: Security review: serve/ and convex/functions/ (dhruvsood12/snap311 @ 74f4003)

Scope read in full: serve/app.py, serve/classifier.py, serve/claude_report.py, serve/citydata.py,
serve/prompts/report_v1.txt, convex/functions/{reports,schema,writeLimits,seed}.ts, convex/functions/_generated/api.d.ts,
contracts/*.schema.json, ml/infer.py, ml/data.py, ml/geoprior.py (the ml/ code reachable from /classify).
Installed versions checked in .venv: fastapi 0.162.0, starlette 1.10.0, uvicorn 0.54.0, pillow 13.0.0,
anthropic 2.3.0, jsonschema 4.26.0, python-multipart 0.0.33. Ghostscript is not installed on this Mac.

## Result: No findings

Nothing met the bar of >80% confidence with a concrete attack path from untrusted input.

## Attack paths checked and why each is safe

### Injection
- **SoQL injection (citydata.nearby_open / nearest_address / compute_fix_times).** Every interpolated value is
  server-controlled or type-forced.
  - `label` is checked against the categories.json allow-list before `FILTER[label]` is read (app.py:223, app.py:247,
    citydata._check_label).
  - lat/lng are FastAPI floats (/context) or JSON numbers bounded by `_report_request_problem` (/report). get_context
    then calls `float()` again, and the query formats them with `:.6f`, which can only emit digits, `-`, `.`, `nan`
    or `inf`.
  - `since` is server time.
  - The outbound host is fixed (`https://data.sf.gov/...`). The attacker controls only numeric query values, so
    there is no SSRF either.
- **Prompt template injection (claude_report.build_prompt).** `string.Template.substitute` is single-pass. A `$name`
  inside user_note, language, address or display_name is inserted literally and never expanded. The template file
  path is fixed.
- **Path traversal.** No request value reaches a filesystem path. The UploadFile filename is never used. The cache,
  prompt, contract and env-file paths are constants or operator env.
- **Command execution.** No subprocess, shell, eval or exec. The only route to a subprocess would be Pillow's EPS
  plugin, which runs Ghostscript when ModelClassifier calls `.convert("RGB")`. Ghostscript is not installed (`which gs`
  finds nothing), so that path is inert.

### Deserialization / code execution
- `torch.load(..., weights_only=True)` and `np.load(..., allow_pickle=False)` read operator-supplied artifacts only.
  No pickle, torch or numpy load touches request data. Request images go only to PIL decode, and the only risk
  there is DoS (excluded).

### Secrets
- ANTHROPIC_API_KEY is passed only to `anthropic.Anthropic(api_key=...)` (claude_report.py:188). It is never logged
  or returned.
  - /report error bodies are fixed strings.
  - Logged ReportError text holds the exception type and at most 200 characters of the SDK or Anthropic API error
    message, which never contains the key.
  - `log.exception` tracebacks don't include local variables.
  - /health returns only a boolean `report_ready`.
- SODA_APP_TOKEN goes only in an `X-App-Token` header to the fixed data.sf.gov host. All DataSF exceptions are
  swallowed in get_context's worker threads.
- There is no static-file mount, so the repo-root env file is not reachable over HTTP.

### Spend abuse on /report
- Order: schema and size validation (app.py:233), then the rate limit (app.py:236), then the Claude call. The
  "hour" and "day" keys are global constants, not derived from any request value. Header spoofing therefore can't
  raise total spend above 30/hour or 100/day (defaults).
- At most one billed call per request. `_call` retries only after a TypeError raised in the SDK before any request
  is sent, or after a 400 BadRequestError, and Anthropic doesn't bill a 400. max_retries=0.
- Per-request cost is bounded.
  - One server-built image block: `source.type=base64`, with media_type from an enum, so there is no URL or PDF
    source.
  - Free text is capped at 8,000 JSON characters total. `language` appears about 4 times in the prompt, which
    stays small.
  - user_note is capped at 500 characters, and max_tokens is 4096.
- **Per-IP key spoofing.**
  - With TRUST_CF_CONNECTING_IP=1, `cf-connecting-ip` is set by the Cloudflare edge. The server binds 127.0.0.1,
    so a request can only arrive through the tunnel.
  - With it off, uvicorn 0.54's ProxyHeadersMiddleware is on by default and trusts 127.0.0.1 and ::1 (cloudflared's
    source address). It takes the *rightmost* untrusted X-Forwarded-For hop (uvicorn/middleware/proxy_headers.py:180),
    which the Cloudflare edge appends. A client-supplied XFF therefore cannot change the per-IP key.
  - Either way the global caps bound the spend.
- CORS `*` and DNS rebinding against 127.0.0.1: no cookies or credentials exist, and the endpoints are public by
  design. Total spend is still capped by the same global limits.

### Convex authorization / IDOR
- Public functions: `reports.save`, `reports.confirm` (mutations) and `reports.listRecent`, `reports.clusters`
  (queries).
- `seed.demo` and `seed.clear` (which delete) are `internalMutation`, so a client can't call them.
- `takeWrite` is a plain helper, not a registered function. The `writeLimits` table has no public reader or writer.
- `save` validates args against `reportFields`. Convex rejects extra fields, so a caller can't set
  `confirmations`, `_id` or `_creationTime`.
- `confirm` takes `v.id('reports')`, so it can't patch a writeLimits row. It is the app's public "+1", by design.
- No public update or delete exists. Ids are listed publicly, but the only id-taking mutation is the intended
  public +1.
- listRecent and clusters return public report data (excluded by the brief). They contain no secrets or server-only
  fields.

### Data exposure
- /context returns public DataSF case ids and addresses near the point.
- A /report response goes only to its requester.
- No request content (image, note, location) is logged.

## Observations below the bar (not findings; listed for the second pass)
- **NaN passes Convex `save` checks** (convex/functions/reports.ts:23-33). A direct client can send NaN as a Convex
  float64, and `Math.abs(NaN) > 90` and `NaN < 0 || NaN > 1` are both false. Likewise Infinity for
  `city_open_nearby`. The impact is map data integrity, or a client-side render failure (DoS), so it is excluded.
- **Global write limits in Convex** (convex/functions/writeLimits.ts): one row per mutation name for all users, so
  one caller can use up the 20 saves or 60 confirms per minute for everyone. This is DoS or rate-limit design, so
  excluded. `confirm` lets one user add unlimited +1s within that cap: an integrity issue on a public counter, by
  design.
- **README inaccuracy** (serve/README.md): it says that without TRUST_CF_CONNECTING_IP the per-IP limit sees only
  the tunnel. In fact uvicorn's default proxy-header handling resolves the Cloudflare-appended client IP. A tunnel
  that forwards a client's X-Forwarded-For unchanged without appending (for example raw `ssh -R`) would let a client
  pick its per-IP key. The global caps would still bound spend, so this is not a spend bypass.
- **Ghostscript.** If Ghostscript is ever installed with CLASSIFIER=model, /classify would pass attacker PostScript
  to `gs -dSAFER` through Pillow's EPS plugin. Restricting decoding with
  `Image.open(..., formats=["JPEG", "PNG", "WEBP"])` in serve/classifier.py:45 and :69 would close this. It is not
  exploitable today.
