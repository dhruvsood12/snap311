# serve/ (A hosts it; B owns the Claude part)
- `app.py`, `classifier.py`, `tests/`, `requirements.txt`: A ([hackathon brief](../docs/archive/roles/A-training.md))
- `claude_report.py`, `prompts/`: B ([hackathon brief](../docs/archive/roles/B-eval-claude.md))
API shapes: [contracts/](../contracts/README.md). Runs on the Mac (MPS) at `127.0.0.1:8000`; a physical phone reaches it through a tunnel such as cloudflared.

**The Anthropic key and its spend.** Only `/report` and `eval/claude_zeroshot.py` use `ANTHROPIC_API_KEY`, read from the gitignored repo-root `.env`. The key never leaves the server: it is never in a response or in the app, and error responses carry fixed text rather than upstream messages.
- Request bodies are capped at 11 MB (`BodySizeLimit` in `serve/app.py`), and the 413 closes the connection. A declared `Content-Length` over the limit is refused before any of the body is read. A chunked body is refused as soon as the server has read more than 11 MB of it, so a request holds at most about 11 MB of body bytes; parsed JSON can take more memory than that. The multipart parser spools `/classify`'s upload, which is under the same cap, and the endpoint loads at most 10 MB plus one byte of the image into memory. A malformed body gets a short 400 that doesn't echo it.
- `/report` checks every request against `contracts/report.request.schema.json` before calling Claude. It also caps the image at 7,000,000 base64 characters (about 5 MB) and the other fields at 8,000 characters, and requires a real map point, so no single request can be made expensive.
- It is rate limited per client IP, overall per hour and overall per day. The defaults are 5 per 10 minutes, 30 per hour and 100 per day; `REPORT_LIMIT_PER_IP`, `REPORT_LIMIT_GLOBAL` and `REPORT_LIMIT_DAILY` in `.env` change them. The counters reset when the server restarts.
- Without a key, a valid `/report` answers 503 every time. The key check runs before the rate limit, so a keyless API never uses or reports rate-limit budget.
- The hard ceiling is the key's Console workspace spend limit; use a capped, non-default workspace.
- The server binds `127.0.0.1`, so only this Mac can reach it until a tunnel is started.

Behind a Cloudflare tunnel, set `TRUST_CF_CONNECTING_IP=1` so the `/report` rate limit counts each client by the `cf-connecting-ip` header Cloudflare sets.
- Without it, the limit uses the client address uvicorn reports.
- uvicorn's proxy-header handling is on by default and trusts the addresses in `FORWARDED_ALLOW_IPS`. The default is `127.0.0.1,::1` in uvicorn 0.54, the version in the `.venv` the API runs from, and `127.0.0.1` only in older releases. The local tunnel connects from a trusted address, so the client address is the last untrusted `X-Forwarded-For` entry. Cloudflare appends that entry itself.
- A tunnel that passes a client's own `X-Forwarded-For` through unchanged would let that client choose its per-IP key. The hourly and daily limits are global either way, so total spend stays bounded.

`/classify` decodes uploads only as JPEG, PNG or WebP (`UPLOAD_FORMATS` in `classifier.py`). Any other format is a 400, and no other Pillow decoder runs.

`tests/conftest.py` points `SNAP311_ENV` at a file that does not exist and drops `ANTHROPIC_API_KEY`, so the tests never load a developer's `.env` or key. It runs first when pytest is given `serve/tests`, as CI and `scripts/check_all.sh` do. A bare `pytest` from the repo root collects other folders first, so if one of their modules ever imports `app.py` at import time, `test_the_app_under_test_never_loads_a_developer_key` fails.
