# Hosting the API

Where Fixline's server could run, and what has to change first. **Nothing here has been built or deployed.** The API runs on Dhruv's Mac and isn't public ([STATUS](STATUS.md#live)). The short answer is [one small always-on machine](#the-pick).

Checked on December 23, 2026 against `main` at `eee761a`, the merge of #303. The line numbers are from it. No price or provider limit could be looked up, so none is given; [pages to check](#pages-to-check) says what to read. Hosting the API doesn't put the app on anyone's phone: that still runs from source in Expo Go.

## What has to run

| Part | What it is | How it gets there |
|---|---|---|
| API | One FastAPI process (`serve/app.py`), with `ml/infer.py` for the model | The repo, and the versions in `serve/pinned/requirements.txt`. PyTorch, torchvision and timm aren't pinned there |
| Image model | `member_0.pt` (373 MB), `member_1.pt` (344 MB) and `model_meta.json`. No doc gives the sizes; these are the release's own (`gh release view val-logits --json assets`) | By hand from the `val-logits` release, then renamed ([CONTRIBUTING](../CONTRIBUTING.md#things-that-dont-belong-in-git)) |
| Boundary file | `serve/cache/ca_boundaries.v1.geojson`, 5.58 MB (`docs/evidence/v2/boundaries_check.json`: `geojson.megabytes`) | `scripts/fetch_boundaries.sh`, which needs a signed-in `gh`. Or copy the file in |
| San Diego's daily file | The city's open requests, 31.8 MB on December 17 (`docs/evidence/v2/sd_mapping_check.json`: `files`) | The API downloads it at start, then at most once a day (`serve/cities/sd.py:72`, `:767`). It keeps the eight columns it uses, not the text residents typed (#386) |
| Fix-time caches | Small JSON files for San Francisco and Los Angeles | The API fills them at every start, and again once they are a day old |
| Secrets | `ANTHROPIC_API_KEY`, for written reports only. `SODA_APP_TOKEN`, optional, for the San Francisco and Los Angeles data services. For map writes (#251), `MAP_CONVEX_URL` (the map's address) and `MAP_WRITE_KEY`. Without both, Add to map and +1 answer 503. `MAP_AREA_CITIES`, a setting rather than a secret, lists the cities whose saves get an area name (#306); it is empty by default, and only `sd` can be on today | The host's secret store. Without the Anthropic key, `/report` answers 503 and the rest works. `MAP_WRITE_KEY` has to be set on the map deployment too |
| Live map | Convex, already online. The app reads it directly, and its writes go through the API (`serve/mapwrite.py`) | No change. The app needs `EXPO_PUBLIC_CONVEX_URL`, and the deployment needs `RETENTION_ENABLED` set to `true` and the same `MAP_WRITE_KEY` as the API |

### What the code assumes today

| Assumption | Where | What hosting can break |
|---|---|---|
| One process that stays up | The report budgets (`serve/app.py:81`) and each endpoint's limits (`:375`) are variables in memory | A restart sets every count to zero. Two workers or two machines each count alone, so every cap doubles, the 100 reports a day included. #251's map limits, each caller's and everyone's, are in memory too (`serve/mapwrite.py`) |
| A local folder it can write | `serve/cache/`: `serve/geo/resolver.py:45`, `serve/cities/sd.py:55`, `serve/cities/la.py:67`, `serve/citydata.py:58` | If the disk is wiped, San Diego's file is downloaded again at every start, and the boundary file has to be put back |
| The model loads before the port opens | `serve/app.py:490` | After a cold start, the first visitor waits for it |
| `CLASSIFIER=model` is set | `serve/classifier.py` | Without it, the API doesn't start and says why (#315). `CLASSIFIER=stub` starts it with made-up answers, so check `model_version` in `/health` |
| Work goes on between requests | Refresh threads: `serve/cities/sd.py:979`, `serve/cities/la.py:527`, `serve/citydata.py:531` | A host that pauses the processor between requests can stall them |
| The caller is the socket peer, or a tunnel on this machine | `serve/app.py:470`, `serve/README.md:18` | Behind a host's proxy, everyone looks like one caller and shares one limit |
| No NVIDIA GPU | `ml/infer.py:56` | On one, the model switches from float32 to bf16. [The accepted model is float32](DECISIONS.md#2026-11-01) (#316) |

## What it needs from a machine
Everything below was measured on the Mac. **Nothing has been measured on a server.**

| | Known | Not measured, and how to measure it |
|---|---|---|
| **Memory** | The model takes 1.83 GB of the Mac's GPU memory (`reports/parity_ens2-siglip2-dinov2-s13.json`: `timing.mps_driver_allocated_gb`). The boundary lookup, run on its own, peaked at 130.6 MB (`boundaries_check.json`: `peak_rss_mb`). A San Diego refresh holds the city's whole file in memory until it's checked and cut down, capped at 128 MiB (`serve/cities/sd.py:68`) | The whole process without a GPU. Start it on the candidate machine, send 20 photos and one `/context` per city, and read the container's peak memory |
| **Processor** | One photo takes 507 ms on the Mac's processor (`reports/parity_ens2-siglip2-dinov2-s13_cpu.json`: `timing.single_image_probs_ms_median_of_10`) and 146 ms on its GPU (the same field in the first file). Both chose the same category on all 340 validation photos (`..._vs-cpu-fp32.json`: `ensemble.top1_agreement`). The API handles one photo at a time (`serve/classifier.py:74`) | Any server's processor, Intel and AMD included. Read `latency_ms` in the `/classify` answers. `eval/parity.py` compares the answers |
| **Disk** | About 755 MB: the model, the boundary file and San Diego's file, added up from the first table. That counts the city's whole San Diego file. Since #386 the server keeps only eight of its columns; how much smaller that is hasn't been measured. A refresh briefly writes a second copy of those columns | The Python packages and the image. Build it and run `docker image ls` |
| **Start time** | Loading the model takes 2.19 s on the Mac's processor (`..._cpu.json`: `timing.load_s`). San Francisco's fix times then take about 10 s in the background, by the code's own note (`serve/citydata.py:14`) | A whole start. Time it from launch to the first `/health` answer, then until a San Diego `/context` says `nearby_checked: true` |

## Three shapes that fit

| | A small always-on machine | A container service that scales to zero | The Mac, with a tunnel |
|---|---|---|---|
| **What it takes** | A Linux machine, one container, a disk folder for the cache, and for HTTPS a tunnel, or a proxy that passes the original `Host` on ([why](#before-going-public)) | An image in a registry, the model inside it or on mounted storage, and a cap of one instance | `cloudflared`, and the tunnel command in [serve/README.md](../serve/README.md#running-it-v2-jurisdictions) |
| **Cold start** | Only after a deploy or a reboot | After every idle spell. The app gives up on a photo after 10 s (`mobile/src/api/http.ts:13`) | None while the Mac is awake |
| **In-memory limits** | Hold until a restart | Reset at every cold start, so the daily cap no longer covers a day | Hold until a restart |
| **Cost shape** | The same every month, used or not | By use, plus storage | No new machine |
| **Upkeep** | System updates, disk and restarts | No system to update, but more host settings to get right | Keep the Mac awake, online and patched |
| **What it breaks** | Caller addresses, until the container trusts the tunnel ([below](#the-example-dockerfile)) | The daily cap, caller addresses, background refreshes, and the city files unless storage is mounted | Nothing in the code. It's down when the Mac is, and it opens a personal computer to the public |

Claude's cost is the same in all three. It depends on the reports written, not on where the server runs.

## The pick
**One small always-on machine, running one container with one uvicorn process, reached only through a Cloudflare tunnel.** The code already expects one long-lived process with a local disk, so the limits, the daily cap and San Diego's file work there without a code change, while scaling to zero would reset the cap and make most of a few users' visits a cold start. The Mac with a tunnel is enough for an afternoon's demo, but not for a link that should still work next month.

## The example Dockerfile
[`docs/hosting/Dockerfile.example`](hosting/Dockerfile.example) **has never been built.** Only its file list was checked: from a folder with nothing else in it, `serve.app`, `serve.claude_report` and `ml.infer` import on the Mac. The model wasn't loaded there.

- **It holds no model, boundary file, key or anything from `data/`.** Mount the model folder read-only at `/app/artifacts/ens2-siglip2-dinov2-s13`, and a folder with the boundary file at `/app/serve/cache`, writable by user 10001. Pass secrets as environment variables. Build from a fresh clone, so that no key, photo or model file is in the build folder.
- **PyTorch and timm** are at the versions the Mac was measured with (`..._cpu.json`: `environment`). No file records torchvision's version, so pip picks one.
- **It starts with `--no-access-log --no-proxy-headers`,** as [serve/README.md](../serve/README.md#running-it-v2-jurisdictions) asks for anything not behind the tunnel. Behind any proxy, that puts all callers in one bucket.
- **Behind a Cloudflare tunnel:**
  - publish the port on the machine's `127.0.0.1` only, drop `--no-proxy-headers` and set `TRUST_CF_CONNECTING_IP=1`;
  - set `API_HOSTS` to the tunnel's public name. Without it, every request through the tunnel is refused;
  - set `FORWARDED_ALLOW_IPS` to the address the tunnel's requests come from. Inside a container that is usually Docker's own address, not `127.0.0.1`. Never set it to `*`: uvicorn 0.54 then believes the first address in `X-Forwarded-For`, which a caller can write;
  - test it. Use up `/jurisdiction`'s 60 calls a minute from one network, then check that a phone on another still gets an answer.

## Before going public

| Item | Status | What is left |
|---|---|---|
| One caller key for `/report` (#276), API docs pages off (#254), CORS closed (#253) | **Done** in #303 | Leave `API_DOCS` unset on the host |
| No city calls for Los Angeles or San Diego without the boundary file (#222) | **Done** in #303 | Check `boundaries_version` in `/health` on the host |
| No made-up answers | **Done** (#315) | Set `CLASSIFIER=model`. The API refuses to start until a classifier is named. Never set `CLASSIFIER=stub` on the host: its categories are invented, and the app's result screen doesn't mark them |
| Unknown hosts refused | **Done** (#324) | Set `API_HOSTS` to the server's public name. Without it, the API answers only to `localhost` and IP addresses, and refuses everyone who comes by name with a 421 ([serve/README.md](../serve/README.md)). **Whatever sits in front has to pass the original `Host` on.** If it puts `localhost` or an address there instead, every request is accepted and the check is off, with no sign of it. To find out, start the API without `API_HOSTS` and open `/health` by the public name: a 421 is right, and a 200 means the name was rewritten. Then set `API_HOSTS`: the public name must now give a 200. If it's still a 421, the proxy sends some other name; fix that in the proxy, and never list its own internal name here, because that switches the check off |
| Other websites refused | **Done** (#322) | Serve the API over HTTPS only. On an `http` address a browser doesn't say which website a plain GET came from, so a website could still make a visitor's browser ask `/context` or `/jurisdiction` |
| Trusted proxy addresses | **Open** (#316) | Set and test `FORWARDED_ALLOW_IPS`, as above |
| Access log off | **Done** in the start command, with a filter behind it (`serve/logfilter.py`) | Keep the flag on the host |
| The host's own request log | **Open** (#316) | `/context` and `/jurisdiction` carry the resident's point in the address, and our filter can't reach a proxy's log (`serve/README.md:60`). Turn that log off, or drop the query from it |
| Our own logs | **Done** for content: error classes, never the message (`serve/README.md:58`). **Open** for how long (#316) | Choose how long the host keeps them |
| Daily report cap | **Done,** in memory: 100 a day in all, and a third of that for one caller (`serve/app.py:38`, `:150`) | It resets on a restart |
| Anthropic spend limit | **Open** ([STATUS](STATUS.md#next-needs-dhruv), item 4) | Dhruv confirms it in the Console. It's the one cap that a restart can't reset |
| Map writes | **Done** (#251), live since December 24, 2026 | Give the host the map's key. There is still no sign-in: once the API is public, a script can call it directly and add false pins, up to 100 a day from one caller and 1,000 a day in all (`serve/mapwrite.py`). From v2.0.3 on it can only add them where `/report` would write a report, which today is San Francisco ([#354](https://github.com/dhruvsood12/snap311/issues/354)). Host a version that has that check, with the boundary file. Decide before hosting whether that's strict enough |
| Connections that stall | **Partly done** (#371) | A request body that stops arriving gets a 408 after about a minute, and its connection is closed. Still open: a cap on the number of connections (`--limit-concurrency`), and a time limit for one that sends nothing or never finishes its headers. uvicorn has no such limit, so that part needs a proxy in front, or another server. A sender that drips one byte every few seconds can still hold a connection ([serve/README.md](../serve/README.md)) |
| A tap that can be lost while another finger rests on the screen | **Open** (#361) | *Call 911* is among those buttons. The repair comes before the app is hosted ([decision](DECISIONS.md#2026-12-30)) |
| HTTPS only | **Open** (#255) | The app still accepts an `http` address |
| Data retention | **Done.** The API saves no photo, location or note. The map hides entries after 90 days, then deletes them, except for the made-up demo reports | Set `RETENTION_ENABLED` and `MAP_WRITE_KEY` again on any new map deployment |
| Privacy policy | **Open** (#316) | It names a tunnel service, but not a company that hosts our server |
| "No public API" | **Open** (#316) | [SECURITY.md](../SECURITY.md) and the [README](../README.md) say so today |
| Knowing when it's down | **Open** (#244) | `/health` doesn't report San Diego's file, and nothing watches `/health` |
| Backups | **Open** (#316) | The API has nothing to back up. The map has been exported by hand, and no schedule is written down |

The other known gaps are in [SECURITY.md](../SECURITY.md#not-protected-yet).

## Rolling back
1. **If it's spending, stop that first.** Remove `ANTHROPIC_API_KEY` from the host and restart, or turn the key off in the Console. `/report` answers 503, and the app offers the details to copy.
2. **Go back a version.** Tag each image with its commit, and start the last one that worked. The model and the cache are outside the image, so they stay.
3. **Check it.** `/health` should show `ens2-siglip2-dinov2-s13` and `geo-boundaries-v1`. Then compare with the [rollback triggers](RELEASE.md#rollback-triggers).
4. **Or go back to the Mac,** with the tunnel command. The app's API address is fixed when its bundle is built (`docs/PHONE_RUN.md:38`), so use a hostname you own and can point at either machine, and put it in `API_HOSTS` on both.

The map is separate, so rolling back the API changes nothing on it. But an API from before #251 has no map routes, and the map takes writes only from the API: with an older one, nobody can add to the map.

## Pages to check
The names are examples from memory, not recommendations. None of these pages was opened for this guide.

- **Always-on machine** (such as DigitalOcean, Hetzner or AWS Lightsail): the pricing page, at the memory you measured, with disk and traffic.
- **Scale to zero** (such as Google Cloud Run or Fly.io): pricing, the idle price included. Limits on memory, request size (ours goes up to 11 MB) and request time (the app waits 45 s for a report, `mobile/src/api/http.ts:15`). Whether the processor runs between requests, what the request log records, and which header carries the caller's address.
- **Tunnel:** Cloudflare's pages on Tunnel, its plans and terms, its request headers and what it logs.
- **All three:** Anthropic's page on workspace spend limits, PyTorch's install page (for a build without GPU libraries), and the Python image's page on Docker Hub, to pin the image by digest.
