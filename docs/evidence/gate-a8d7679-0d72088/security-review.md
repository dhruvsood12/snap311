# /security-review: a8d7679..0d72088 (end of round F)

- **Range:** a8d7679..0d72088, 67 files: mobile/src, mobile/scripts, serve/app.py, serve/tests/test_contracts.py, serve/README.md and docs/evidence.
- **Review tree:** snap311-check-fa1, detached at 0d72088 and soft-reset to a8d7679, so `git diff HEAD` is the range.
- **Method:** the skill computes its own diff from the session's directory (CalHacks), and that came out empty. The skill's method was therefore applied to the review tree's `git diff HEAD`: one identification sub-task with the full brief (objective, categories, exclusions, methodology, output format), then false-positive filtering of each finding.
- **Excluded files:** none of data/test.csv, reports/claude_baseline_ids.csv, reports/*.csv, reports/*.json or any .env file is in the range, and none was opened.

## Result

**No findings.** Nothing reached High or Medium at the >80% confidence bar, so there was nothing to send to false-positive filtering.

## What was checked (identification sub-task, verbatim summary)

**`serve/app.py`: the `BodySizeLimit` ASGI middleware**
- **Bypass via Content-Length:** a declared length over the limit, or longer than 20 digits, gets a 413 before the app runs. A missing, non-numeric or understated header falls through to `counted_receive`, which counts the bytes as they arrive and raises once the total passes the limit. So chunked uploads and false headers are caught too. If a request has duplicate Content-Length headers, `dict()` keeps the last one. That doesn't matter, because the byte count is the real check and uvicorn's parsers reject conflicting lengths anyway.
- **Handlers running on a partial body:** the raise happens inside FastAPI's form/JSON body parsing. FastAPI turns that into an HTTPException(400) whose `__cause__` is `_BodyTooLarge`. The endpoint function never runs. `/classify` gets its `UploadFile` and `/report` gets its `body: dict` only after parsing succeeds, so no handler side effects (classifier, Claude call) happen on a truncated body.
- **Response sent twice:** `guarded_send` drops every message while `over and not started`. The middleware sends its own 413 only in that same state, so there is never a second `http.response.start`. If a response had already started when the limit tripped, no 413 is sent. The client gets a truncated response, which is not a security issue.
- **Swallowed exceptions:** an exception is only suppressed when `over` is true and its cause/context chain, or an ExceptionGroup subgroup, contains `_BodyTooLarge`. Anything else is re-raised to Starlette's ServerErrorMiddleware, which returns a generic 500 with no traceback (`debug` is not enabled). The traversal is guarded against cycles. `BaseExceptionGroup` needs Python 3.11 or later: CI runs 3.12 and the local runtime is 3.13.
- **Ordering:** CORS is added after the limiter, so it wraps it. The limiter sits inside ServerErrorMiddleware and outside ExceptionMiddleware. Non-HTTP scopes (lifespan) pass straight through. CORS `*` already existed before this range.
- **`/classify` `image.read(MAX_IMAGE_BYTES + 1)`:** this is a tighter read bound. The size check and the 413/400 behaviour are unchanged.

**Client (`mobile/src`)**
- **`plusOnes.ts`:** an in-memory set and map of report IDs (public Convex IDs) that track +1 state in the UI. Nothing is persisted, logged or sent anywhere new.
- **`mapSave.ts` `plusOneProblem` and `ClusterCard`/`AddToMap` error handling:** `ConvexError.data` is only compared to fixed strings (`rate_limited`, `report not found`). Error contents are never shown, logged or announced. Users only see fixed copy from `a11yText.ts`.
- **`_layout.tsx`/`about.tsx`:** the `welcome` route's `from` param only chooses the presentation style.
- **Risky APIs:** the diff was grepped for `Linking`/`openURL`, `fetch`, `console.*`, WebView, eval, storage, clipboard and secrets. Nothing new beyond the above.

**Tests and docs:** `serve/tests/test_contracts.py` adds ASGI-level tests of the middleware, with no network calls or secrets. `serve/README.md` and the `docs/evidence` notes and JPEGs are evidence only.

## Below the bar (not reported)

If something trips the limit after a response has started, the client gets a truncated response instead of a 413. That's a robustness issue, not a security one.
