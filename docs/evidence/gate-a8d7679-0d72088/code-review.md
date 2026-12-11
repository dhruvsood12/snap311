# /code-review high: a8d7679..0d72088 (end of round F)

- **Range:** a8d7679..0d72088, 67 files, +2529/-382. Code: 14 in mobile/src, 11 in mobile/scripts, mobile/package.json, serve/app.py, serve/tests/test_contracts.py, serve/README.md. The rest is docs/evidence.
- **Method:** the review tree is snap311-check-fa1, detached at 0d72088 and soft-reset to a8d7679, so `git diff HEAD` is the range.
- **Angles:** line-by-line diff scan, removed behaviour, cross-file callers and callees, and conventions against the repo CLAUDE.md (rule 10, style).
- **Sealed paths:** none in the range. None were opened.
- **Effort:** high, so there is no verify pass. Findings are deduplicated only.

## Findings

### 1. important: welcome close guard reopens after 1 s, mid-navigation

`mobile/src/app/welcome.tsx:28`, correctness.

A second Skip, Close or Back during a slow welcome close navigates twice. close() now clears its `closed` guard after CLOSE_RETRY_MS (1 s) whether or not the first router.back()/replace('/') has finished, and the timer is not cleared on unmount. Fix: reset the guard only when the close did not happen (for example on focus or a failed navigation), or clear the timer on unmount and keep the guard set while the screen is closing.

Failure scenario: under host load the welcome close transition can take more than 1 s (commits of 2.4 s were measured this round). A user opens How Fixline works from About and taps Skip, then taps again after 1 s. The second call runs while the first back() is still animating; with the stack already popped, canGoBack() is false and router.replace('/') moves them to the Report tab instead of back to About.

### 2. important: map load/offline news re-delayed by each cluster update

`mobile/src/app/(tabs)/map.tsx:293`, correctness.

The live map's "loaded" or "offline" announcement can be postponed for as long as cluster updates keep arriving. The statusNews effect depends on `clusters`, and setSaid now runs inside the 500 ms timer, so every update before it fires clears and restarts the timer. Fix: drop `clusters` from that effect's deps (read the latest clusters through a ref when the timer fires), or mark the news as pending so a re-run does not reset the timer.

Failure scenario: a TalkBack user opens the Map tab while reports are being added or +1'd, so listClusters updates more often than every 500 ms. Each update re-runs the effect, clears the pending timer and starts a new one, so the 'loaded' summary is said late or not until the stream goes quiet. Before this change setSaid ran at once and only the speech was delayed.

### 3. nit: remounted AddToMap restarts the waiting-note clock

`mobile/src/components/AddToMap.tsx:66`, correctness.

After a remount during a save (for example after the category picker swaps the view), the "waiting to reach the live map" note comes a full OFFLINE_AFTER_MS later than it should. `started` is initialised to Date.now() on mount, not when the save began, so the stall clock restarts. Fix: keep the save's start time with the save state in Result's mapSaves entry and pass it in, or treat a remount while saving as already started.

Failure scenario: the user taps Add to map, opens and closes the category picker 4 s later (the card remounts with state 'saving'), and the save hangs. The note and its announcement come OFFLINE_AFTER_MS after the remount instead of after the tap, so the user waits longer in silence.

### 4. nit: a '+1 gone' result is not remembered across card reopen

`mobile/src/plusOnes.ts:1`, correctness.

After a +1 fails because the report is gone, reopening the card offers "Same issue? +1" again. plusOnes only remembers successful +1s (`given`) and pending requests; the new 'gone' outcome from plusOneProblem is kept only in the PlusOne component's state. Fix: remember gone report ids in plusOnes as `given` is remembered, and start PlusOne in 'gone' for them.

Failure scenario: on the map a user taps +1 on a report that was deleted meanwhile and hears 'This report is no longer on the map.' They close the card and reopen the place before the live query drops it. The button is back to 'Same issue? +1', and tapping it fails again with the same message.

## Checked and not reported

- **Conventions (CLAUDE.md rule 10):** no inline code comments and no em-dashes in any added code line (scripted scan over mobile/src, mobile/scripts and serve).
- **serve/app.py BodySizeLimit:**
  - BaseExceptionGroup needs Python 3.11+, and CI runs 3.12 (.github/workflows).
  - A chunked body over the limit is refused while it streams; a test covers it at test_contracts.py:317.
  - The middleware suppresses the app's own response while the body is over the limit, then answers 413 with `connection: close`.
  - `/classify` reads at most MAX_IMAGE_BYTES + 1.
- **map.tsx "synced":** it relies on Convex resetting `retries` once it has synced past the reconnect (web_socket_manager.js:269-271), which it does.
- **PlusOne:** it is keyed by reportId (ClusterCard.tsx:257), so its initial state is per report.
- **Counted pins on iOS:** the ring is wider than the fixed 48 pt box at 2x text, but docs/evidence/a11y/pin-letters/notes.md shows it rendering at AX5 on the Simulator.
- **moveFocus migration** (#123, #129) and the Result/Report focus code (#124, #126, #128): reviewed in their PRs, and nothing new here.
