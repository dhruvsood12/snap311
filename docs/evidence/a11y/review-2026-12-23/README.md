# Accessibility review of 2026-12-23

`report.md` is the reviewer's report, copied unchanged. A fresh agent with no part in designing or building Fixline read the code of `main` at `eb78037`. It used no simulator and no phone, so nothing was heard or seen on a device. The six files beside it are its scripts and their output. Its rendered copy of the README (`readme-rendered.html`) isn't included.

**Result: Fixline doesn't meet WCAG 2.1 AA.** Four findings block it, 12 should be fixed and 12 are minor.

| Finding | Where it is tracked |
|---|---|
| B1. Without seeing the map, nobody can tell where a problem is | #306 |
| B2. Map pins on iPhone have no name | #307 |
| B3. Content out of reach at 200% text in landscape, on the Map tab | #307, and #219 |
| B4. A translated report has no language mark on Android in Expo Go | Accepted by Dhruv on 2026-12-05 (`docs/DECISIONS.md`). It needs an Android build. |
| S1. A 911 warning can be lost | #304 |
| S2 to S4. No quick way to 911, and the order and speech of the 911 card | #305 |

**S1 is wider than the report says.** After the review, the coordinator found that changing the category, or retrying the open-reports check, while Claude is writing also drops an emergency answer. #304 covers both.

**Notes added for #305, for whoever runs the report's device checklist:**
- **Never tap *In danger? Call 911* or *Call 911*: each calls 911 for real.** Since #305 the link is on Report and Result, so it is on screen in most steps.
- **V8 has one more case:** a card that starts below the part of the screen you can see. On Android the scroll to it takes about 250 ms, as long as the wait before the focus move, so check that focus still lands on the title.
