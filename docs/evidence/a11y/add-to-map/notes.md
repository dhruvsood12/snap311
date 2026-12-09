# Add to map: focus, Retry and messages (D4)

Checked on 2026-12-09 with Expo Go, twice:

- at 4ee40a0, the first version;
- at 00554dd, after the review fixes.

Each file below says which.

## What the review fixes changed (00554dd)

- **One button changes in place.** "Add to map" turns into "On the map · See it" instead of being swapped for a new button.
  - TalkBack focus stays on it; see the table below.
  - Keyboard focus should stay too, since the native view stays, but no keyboard was used.
- **A late save is only spoken.** If the save lands after "No connection" was shown, it is announced but focus doesn't move, because the user may have gone on to something else.
  - A refusal still moves focus to its message, even late, because it removes the button that focus was on. This was fixed after the second review; it changes nothing shown in the screenshots.
- **"No connection" waits 1.5 s.** The first time, it appears only after 1.5 s offline while saving, so a socket that is still reconnecting says nothing.
  - It is meant to hide once the socket is back. Only the source guard checks that, because the socket never connected in these runs.
- **The failed message offers a way out:** "Try again, or copy it and file it on sf311.org."

## How the states were made

Nothing here wrote to the live map. For the screenshots only, `add()` in `AddToMap.tsx` was edited so `save(draft)` was never called.

- At 4ee40a0, each tap waited 1.5 s and then:
  - succeeded;
  - threw `ConvexError('rate_limited')`, as the write limit does (busy);
  - threw `ConvexError('unknown category')`, as the checks on a report do (refused);
  - threw a plain `Error`, as a server error does (failed);
  - or never settled, as a save queued without a connection does (waiting).
- At 00554dd, the fake read a list of outcomes from a Metro variable:
  - first tap failed, Retry saved;
  - or, with no connection, the save settled after 7 s.

How the fake's removal was checked:

- At 4ee40a0 by `grep -ci evidence AddToMap.tsx` giving 0.
- At 00554dd the fix was committed first. `git diff --quiet HEAD -- mobile/src/components/AddToMap.tsx` then exited 0 once the fake was reverted.

The app ran on its mock API (no API URL), so "Write my report" made no model or Claude call. For the no-connection screenshots, Metro pointed `EXPO_PUBLIC_CONVEX_URL` at a host that doesn't resolve, so the socket never connected.

## TalkBack

The fixline_talkback emulator: Android 16, TalkBack 16.0.0.738667889. Speech comes from TalkBack's VERBOSE log. "Completed" means the log says the utterance finished (`returned true`). Each row starts with TalkBack focus on the button, followed by a double-tap.

| Outcome | Commit | Heard | Focus after |
|---|---|---|---|
| Failed | 00554dd | "disabled" while saving, then "Couldn't add this to the live map. Try again, or copy it and file it on sf311.org." (completed) | Stays on the same button, now "Retry add to map" |
| Saved, from Retry | 00554dd | Two cut-off fragments, "ON THE MAP · SEE IT" and a stale "On the map · See it, busy". Then "On the map · See it" (completed) and "Added to the live map." (completed). | The same button, now "On the map · See it" |
| Refused | 4ee40a0 | "The live map can't take this report. You can still copy it and file it on sf311.org." (completed) | That message. There is no Retry button. |
| Busy | 4ee40a0 | "The map is busy. Try again in a minute." (completed) | Stays on the button, now "Retry add to map" |

The refused and busy paths didn't change at 00554dd for a save that settles while connected.

Before this work:

- a successful add removed the focused button, so focus was lost;
- a refusal kept a Retry button that could never work;
- every error except the rate limit said "Couldn't reach the live map."

## iOS Simulator

iPhone 17 Pro, at the default text size and at AX5 (`accessibility-extra-extra-extra-large`). Nothing is clipped or overlaps at either size.

For the no-connection case at 00554dd, screenshots were taken about every 0.6 s after the tap:

- the first frame shows only the spinner;
- by about 1.5 s the "No connection" note is up;
- at about 7 s the fake save settles, the button shows "On the map · See it" and the note is gone. The note went away because the save settled, not because the socket came back.

VoiceOver was not run. The Simulator has no VoiceOver, and Accessibility Inspector needs the macOS Accessibility permission, which this lane doesn't ask for. The focus move uses `AccessibilityInfo.setAccessibilityFocus`, the same call the place card and the map already use on iOS.

## Files

- `ios-01-saving.jpg` (4ee40a0): while saving, the button shows a spinner.
- `ios-02-busy.jpg` (4ee40a0): busy. "Retry add to map" and "The map is busy. Try again in a minute."
- `ios-03-failed.jpg` (00554dd): failed. "Retry add to map" and "Couldn't add this to the live map. Try again, or copy it and file it on sf311.org."
- `ios-04-saved.jpg`, `ios-05-saved-ax5.jpg` (00554dd): saved. "On the map · See it", at the default size and at AX5.
- `ios-06-rejected.jpg`, `ios-07-rejected-ax5.jpg` (4ee40a0): refused. No Retry, and "The live map can't take this report. You can still copy it and file it on sf311.org."
- `ios-08-waiting.jpg` (00554dd): no connection. "No connection. It's added to the map once you're back online." under the spinner.
- `ios-09-waiting-ax5.jpg` (4ee40a0): the same note at AX5. The note's text and style didn't change, only when it shows.
- `android-02-rejected-talkback.jpg` (4ee40a0): TalkBack's focus box on the refusal message.
- `android-03-busy-talkback.jpg` (4ee40a0): TalkBack's focus box still on "Retry add to map", with the busy message below.
- `android-04-failed-talkback.jpg` (00554dd): TalkBack's focus box still on "Retry add to map", with the new failed message below.
- `android-05-saved-talkback.jpg` (00554dd): TalkBack's focus box on "On the map · See it", the same button.

The gear on each iOS screen is Expo Go's own dev button.

## Not checked

- **VoiceOver on a device.**
- **A real refusal or rate limit from the Convex deployment.** The live map is read-only for this lane. Every error state here came from a `ConvexError` built in the app, so the Convex client's own error path never ran.
  - The client builds its `ConvexError` from the same `convex/values` module, so `instanceof` should hold under Metro, but no real server error was seen.
  - `scripts/map.test.mjs` checks the server side: every `throw` written in `save` is a `ConvexError` with a text, so those refusals can't read as failures; only the write limit says `rate_limited`; and `save` awaits only the write limit and the insert.
  - Argument validation and the schema check on insert throw plain errors. Those read as failed and offer Retry, and the failed message also points to sf311.org.
- **TalkBack for "No connection" and for a save or refusal that lands after it.** It would have needed another Metro restart, and the host was heavily loaded, so the emulator run was time-boxed.
  - `scripts/a11y.test.mjs` runs each effect's timers and calls under a fake clock. It doesn't render the component or run a screen reader.
  - The iOS frames show the note appear and then go away when the save settled. They show no focus or speech, and no refusal after the note.
- **A hardware keyboard or Full Keyboard Access.** The button keeps its native view when it changes, which is what should keep keyboard focus, but no keyboard was used.
