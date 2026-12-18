# V2 must-lands

Items that one V2 PR deferred to a later one. Each row names the PR that must carry it and what has to be true. A row leaves this list only in the PR that lands it, with the evidence that it holds.

| # | Must land in | What has to be true | From |
|---|---|---|---|
| 1 | The /report wiring PR, after #161 and before the California gate opens | When lat and lng are present, /report resolves them. If the point is not SF, or it is unresolved and outside SF, /report answers 503 `{"error":"report_unavailable","detail":"the report writer is not yet available for this city"}` and makes no Claude call. Missing lat and lng keep the v1 behaviour. A /context timeout still resolves from lat and lng and never relies on the empty context. | #159 review, should-fix 2 |
| 2 | The /report wiring PR | v2 output passes the same exact-pack URL and phone check as the eval, and fails closed. | #159 review, should-fix 3 |
| 3 | The P3b Map PR, and every screen that shows a group colour | Every pin or dot carries its own non-colour mark (its letter or glyph), with the group name in text nearby. Colour alone never carries the group: dark Streets and Cleanliness differ only by hue (WCAG 1.4.1). | #163 design review |
| 4 | Any PR that adds a primitive to `mobile/src/components/ui.tsx` | The glass guard exempts `ui.tsx` itself. A new primitive there that wraps `<Glass` is added to the guard, so a screen cannot place glass over the map through it. Glass over the map needs composite contrast tests first. | #163 design review |
| 5 | The P3b Report PR | "Step 1 of 2" (`index.tsx`) does not break at font scale 2.0 on a 360 dp Android screen. | #163 design review |
| 6 | The PR that opens the California gate | It comes after #161, the /report wiring PR (rows 1 and 2), and the P3b Report and Result screens that show the jurisdiction's own name and filing link. Until then the app keeps v1's SF gate. | #162 review |
| 7 | The P3b Map PR | The D/M/U/H agency letters stay exactly as #151 left them, per Dhruv's Dec 17 answer "Keep, but fix the quirks". They change only if Dhruv decides otherwise (see the open questions). | #162 review |
| 8 | The lead's docs (`docs/OVERVIEW.md`, `docs/PHONE_RUN.md`) and Dhruv's CLAUDE.md | uvicorn runs with `--no-access-log`, because the access log would record `/jurisdiction?lat&lng`. | #161 review |
| 9 | Dhruv, before about Jan 23 2027 | The map retention cron stays off (`RETENTION_ENABLED` unset) until an export, a dry-run count and his yes. The first live rows date from about Oct 24, so they reach 90 days around Jan 23. | #160 review |
| 10 | The app PR that reads the new map shape, before any Convex deploy of #160 | The live app handles the privacy projection (no confidence, display_name, first_reported_at, address or title_en; place derived; rounded points). Convex is not deployed with #160's functions until that app build is on Dhruv's phone, then an export, a dry-run backfill count and Dhruv's yes. | #160 review |
| 11 | Before Jan 1 2027 | LA's pack points at the 2027 MyLA311 cases dataset, or the adapter answers unchecked | #157 review |
| 12 | The Map PR | Pin and legend colours match the Result card's colour scheme (work group or agency, per Dhruv's pending decision) before any release or app-store build, so one report never wears two colour codes | #169 review |

## Open questions for Dhruv
- "Dated by day" on the public map: both map queries are live and newest first, and a cluster's id changes to its newest report's, so anyone watching the map sees each save within seconds. Keep it, or delay what the map shows? (#160 review)
- Retire the agency letters in favour of group glyphs in P3b? (#162 review)
