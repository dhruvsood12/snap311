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
- Set it only behind Cloudflare. Never set it on a server that can be reached directly, such as one bound to the Mac's LAN address on `:8001` for a phone run. `_client_ip` in `serve/app.py` then trusts the `CF-Connecting-IP` header with no check of who sent it, so anyone on the network can send a new value with each request and get a fresh per-IP `/report` budget every time. Only the global hourly and daily caps would still hold.
- Without it, the limit uses the client address uvicorn reports.
- uvicorn's proxy-header handling is on by default and trusts the addresses in `FORWARDED_ALLOW_IPS`. The default is `127.0.0.1,::1` in uvicorn 0.54, the version in the `.venv` the API runs from, and `127.0.0.1` only in older releases. The local tunnel connects from a trusted address, so the client address is the last untrusted `X-Forwarded-For` entry. Cloudflare appends that entry itself.
- A tunnel that passes a client's own `X-Forwarded-For` through unchanged would let that client choose its per-IP key. The hourly and daily limits are global either way, so total spend stays bounded.

**Per-client rate limit on `/classify`, `/context` and `/jurisdiction`** (`ClientRateLimit` in `serve/app.py`).
- Each endpoint has a token bucket per client. The client is `request.client.host`, the address uvicorn reports for the socket peer. The limiter reads no header itself, so `TRUST_CF_CONNECTING_IP` doesn't apply to it. Behind the local tunnel, uvicorn's proxy-header handling (above) supplies that address.
- An IPv4 address is its own client. An IPv4-mapped IPv6 address (`::ffff:203.0.113.7`) counts as its IPv4 address, and any other IPv6 address counts as its /64, so rotating addresses inside one /64 or spelling one address another way shares a bucket. A peer that isn't an IP address is keyed on the string as given.
- Over a unix socket, or behind a tunnel that adds no `X-Forwarded-For`, the server sees one peer for everyone, so all users share one bucket. So do the people behind one NAT, such as a demo room or campus Wi-Fi: with the defaults that whole room gets about 30 captures a minute (30 `/classify` and 30 `/context` calls between them). Raise `RATE_LIMIT_CLASSIFY`, `RATE_LIMIT_CONTEXT` and `RATE_LIMIT_JURISDICTION` for an event like that.
- The limit applies with `--root-path` too: the path is matched as the router matches it, without the root path.
- The defaults are 30 `/classify`, 30 `/context` and 60 `/jurisdiction` calls a minute per client. `RATE_LIMIT_CLASSIFY`, `RATE_LIMIT_CONTEXT` and `RATE_LIMIT_JURISDICTION` in `.env` change them; a missing value means the default, and so does one that isn't a whole number from 1 to 1,000,000 (`RATE_LIMIT_MAX`), with a warning logged once for it. A client can spend a minute's budget at once, then gets one call back every 60/limit seconds.
- One full capture, result, map and report run uses 1 `/classify`, 1 `/jurisdiction` and up to 4 `/context` calls (the map reads Convex), so three runs in a minute stay well under the defaults (`test_three_full_phone_runs_in_a_minute_never_see_a_429_with_the_defaults`).
- Past the limit the answer is 429 `{"error": "rate_limited", "detail": "too many requests, try again shortly"}`, the same shape as `/report`'s, with `Retry-After` in whole seconds, rounded up. The app doesn't read `Retry-After` yet; honouring it is a follow-up. It is sent before the request body is read or the endpoint runs. `OPTIONS` requests (CORS preflights included, which a browser sends before each call), `/health` and `/report` (which has its own limits) are not counted.
- The buckets live in memory and reset when the server restarts. At most 4,096 are kept (`CLIENTS_MAX`), least recently used first; past that the oldest is dropped, and its client simply starts again with a fresh bucket. At most once every 10 s (`IDLE_SWEEP_EVERY_S`) the buckets idle for a minute, which are full again, are dropped from the old end, so no request scans them all. The `/report` per-IP counters are kept the same way and keyed the same way (an IPv6 client on its /64, after `TRUST_CF_CONNECTING_IP` picks the address), and the hourly and daily caps are never dropped.

`/classify` decodes uploads only as JPEG, PNG or WebP (`UPLOAD_FORMATS` in `classifier.py`). Any other format is a 400, and no other Pillow decoder runs.

## Running it (V2: jurisdictions)

Start the API with uvicorn's access log off:
```
python -m uvicorn serve.app:app --host 127.0.0.1 --port 8000 --no-access-log
```
- Add `CLASSIFIER=model MODEL_ARTIFACT_DIR=artifacts/ens2-siglip2-dinov2-s13` in front for the real model.
- `/context` and `/jurisdiction` are GETs, so the photo's `lat` and `lng` are in the query string. With the access log on, uvicorn would print every resident's location to the terminal.
- `serve/logfilter.py` is the second line of defence. `app.py` attaches it to the `uvicorn.access` logger, and it replaces the query string of `/context`, `/jurisdiction` and `/classify` with `?<redacted>`, so a server started without `--no-access-log` still logs the method, path and status but no location (`tests/test_access_log.py`). Any other path keeps its query string. A proxy or tunnel in front of the API keeps its own logs, which this filter can't reach.

**The boundary file.** Run `scripts/fetch_boundaries.sh` once from any folder.
- It downloads `ca_boundaries.v1.geojson` from this repo's `geo-boundaries-v1` release with `gh release download`, into the gitignored `serve/cache/`. The release is private, so `gh` must be signed in.
- It installs the file only when its sha256 matches the one pinned in the script. A second run does nothing when the file is already there.
- The API reads the file once, and only when its sha256 equals `BOUNDARIES_SHA256` in `serve/geo/resolver.py`. A different file is ignored with a warning.
- The API loads it at startup. If the file arrives while the API is running, the next `/context` or `/jurisdiction` loads it; no restart is needed.
- To ship a new boundary file: build it with `scripts/build_boundaries.py`, publish it under a new release tag, and update the tag and sha256 in both `scripts/fetch_boundaries.sh` and `serve/geo/resolver.py`. `tests/test_resolver.py` checks that the two agree.

**Without the file:**
- `/context` is v1, unchanged: `serve/citydata.py` (DataSF) answers for any point.
- `/jurisdiction` answers 503 with `{"error": "jurisdiction_unavailable"}`.
- `/health` has `boundaries_version: null` and `jurisdictions: ["sf"]`.

**With the file:**
- `serve/geo/resolver.py` resolves the point offline: a city or unincorporated county in California, or `outside_ca`.
  - `near_boundary` is true within about 150 m of a city line: any edge of an incorporated place. That includes a line with another city, with unincorporated land, LA's enclaves, and a city's own shore where its boundary follows the coast (La Jolla Cove is `sd` with `near_boundary: true`); the file has no water layer to tell a shore from land. A county line between unincorporated areas doesn't count.
  - A point just offshore resolves to its county. A point just over a land border stays outside California.
  - A point far from California, a pole included, is `outside_ca` at once, so no point makes a lookup slow.
  - The file's lines were simplified with a 15 m tolerance, so a point near a line can land on the wrong side. By the build manifest, 99.958% of the original boundary vertices lie within 15 m of the simplified lines, and the farthest is 57.58 m (in San Mateo city).
  - A California point within 15 m of the San Francisco, Los Angeles or San Diego city line therefore answers as that city, with `near_boundary: true`. Within 15 m, neither the simplified file nor phone GPS can tell the true side; the flag is set either way, and a person files.
  - With that snap, a sweep of each first-class city's whole original boundary, every 10 m and 1 m inside, still answers another place at 1 of 16,236 SF points (37.708079, -122.448915, Daly City), 0 of 52,130 Los Angeles points and 2 of 36,171 San Diego points (Poway). All three have `near_boundary: true`.
  - The cost: a point on the neighbour's side within about 12 m of the line answers as the first-class city. 3 m on the neighbour's side, 821 of 823 Daly City points answer SF, 2412 of 2412 Beverly Hills points and 2753 of 2753 Culver City points answer Los Angeles. At 20 m almost none do (2 of 616, 5 of 2223, 0 of 2592).
  - Every figure in this list is from `docs/evidence/v2/boundary_line_check.json`, written by `scripts/check_boundary_line.py` from the original TIGER 2026 places and the boundary file.
- `serve/context.py` sends the point to its adapter in `serve/cities/` (`sf` wraps `serve/citydata.py`; cities without an adapter get `nearby_checked: false`). The pack in `contracts/jurisdictions/` then adds `jurisdiction`, `request_type`, `filing` and `pack_version` (`serve/packs.py`). For San Francisco the body is v1's body plus those four keys.
- `filing` is copied from the pack and never invented. A California city without an adapter gets its link from `ca_generic.json` when one was confirmed. An unincorporated point gets its county's link. Otherwise it gets the name only, with `url: null`. A city resident is never sent to the county's page. A label an adapter city doesn't handle gets the pack's redirect only: its name, link and phone, with no app.
- `GET /jurisdiction?lat=&lng=` returns `{id, kind, name, county, near_boundary, boundaries_version}`. A point off the map, or a missing or non-numeric `lat` or `lng`, is a 400 `{"error": "bad_request", "detail": ...}`, with or without the file. All three bodies are in `contracts/jurisdiction.response.schema.json`.
- The point is resolved before the time-boxed city data call. Only a bad request, an unknown label or a point off the map, is a 400. Any failure of the city data call after that, a timeout or an adapter error (a `ValueError` included), returns the four fields with `nearby_checked: false`.
- Each network city has its own lane (`CITY_SLOTS` in `serve/app.py`: `sf` 6, `la` 4), so a slow or flooded city never holds up another. A call that finds every slot of its city taken is not queued. It answers at once with the city's own body without the network: `nearby_checked: false`, plus its cached fix time and that data's `data_as_of`. For SF that is the body DataSF's failure gives (`serve.citydata.unchecked_context`), and for LA the body without the open check. A call still queued when its caller times out is cancelled, so it never reaches the city. `ca_generic`, `outside_ca` and `sd` need no network on a request (SD reads its in-memory index), so they set `offline = True` and answer on the request thread, as `/jurisdiction` does. Without the file, and for `/report`, SF's v1 call uses the `sf` lane.
- `serve/citydata.py` follows a DataSF redirect only to https on `data.sf.gov` itself, so `SODA_APP_TOKEN` is never sent anywhere else, and refuses an answer over 1 MB (16 MB for the fix-time page), as the LA adapter does.
- `/health` lists the packs that can answer in `jurisdictions` (`sf`, `la`, `sd` and `ca_generic`; never `caltrans`, which is a filing overlay), and has `boundaries_version: "geo-boundaries-v1"` once the file is loaded.
- `/report` still uses v1's context until the V2 report writer is wired in.

`tests/conftest.py` points `SNAP311_ENV` at a file that does not exist and drops `ANTHROPIC_API_KEY`, so the tests never load a developer's `.env` or key. It runs first when pytest is given `serve/tests`, as CI and `scripts/check_all.sh` do. A bare `pytest` from the repo root collects other folders first, so if one of their modules ever imports `app.py` at import time, `test_the_app_under_test_never_loads_a_developer_key` fails.
