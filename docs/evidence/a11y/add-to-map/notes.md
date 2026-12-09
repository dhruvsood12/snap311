# Add to map: focus, Retry and messages (D4)

Checked on 2026-12-09 with Expo Go serving this branch at 4ee40a0.

## How the states were made

Nothing in these shots wrote to the live map. For the shots only, `add()` in `AddToMap.tsx` was edited so `save(draft)` was never called. Each tap instead waited 1.5 s and then:

- succeeded;
- threw `ConvexError('rate_limited')`, as the write limit does (busy);
- threw `ConvexError('unknown category')`, as the checks on a report do (refused);
- threw a plain `Error`, as a server error does (failed);
- or never settled, as a save queued without a connection does (waiting).

The edit was reverted before the commit (`grep -ci evidence AddToMap.tsx` gives 0). The app ran on its mock API (no API URL), so "Write my report" made no model or Claude call.

For the waiting shots, Metro pointed `EXPO_PUBLIC_CONVEX_URL` at a host that does not resolve, so the socket never connected. The Simulator can't turn its own network off.

## TalkBack

fixline_talkback emulator (Android 16, TalkBack 16.0.0.738667889). Speech comes from TalkBack's VERBOSE log. "Completed" means the log says the utterance finished (`returned true`). Each row starts with TalkBack focus on "Add to map", followed by a double-tap.

| Outcome | Heard | Focus after |
|---|---|---|
| Saved | "On the map · See it", then "Added to the live map." (completed), then "selected. On the map · See it, Button, Double-tap to activate" (completed) | The new "On the map · See it" button |
| Refused | "The live map can't take this report. You can still copy it and file it on sf311.org." (completed) | That message. There is no Retry button. |
| Busy | "The map is busy. Try again in a minute." (completed) | Stays on the button, now "Retry add to map" |

Before this change, a successful add removed the focused button, so focus was lost. A refusal kept a Retry button that could never work, and every error except the rate limit said "Couldn't reach the live map."

## iOS Simulator

iPhone 17 Pro, at the default text size and at AX5 (`accessibility-extra-extra-extra-large`). Nothing is clipped or overlaps at either size.

VoiceOver was not run. The Simulator has no VoiceOver, and Accessibility Inspector needs the macOS Accessibility permission, which this lane doesn't ask for. The focus move uses `AccessibilityInfo.setAccessibilityFocus`, the same call the place card and the map already use on iOS.

## Files

- `ios-01-saving.jpg`: while saving, the button shows a spinner.
- `ios-02-busy.jpg`: busy. "Retry add to map" and "The map is busy. Try again in a minute."
- `ios-03-failed.jpg`: failed. "Retry add to map" and "Couldn't add this to the live map. Try again."
- `ios-04-saved.jpg`, `ios-05-saved-ax5.jpg`: saved. "On the map · See it", at the default size and at AX5.
- `ios-06-rejected.jpg`, `ios-07-rejected-ax5.jpg`: refused. No Retry, and "The live map can't take this report. You can still copy it and file it on sf311.org."
- `ios-08-waiting.jpg`, `ios-09-waiting-ax5.jpg`: no connection. "No connection. It's added to the map once you're back online." under the spinner.
- `android-01-saved-talkback.jpg`: TalkBack's focus box on "On the map · See it".
- `android-02-rejected-talkback.jpg`: TalkBack's focus box on the refusal message.
- `android-03-busy-talkback.jpg`: TalkBack's focus box still on "Retry add to map", with the busy message below.

The gear on each screen is Expo Go's own dev button.

## Not checked

- VoiceOver on a device.
- A real refusal or rate limit from the Convex deployment. The live map is read-only for this lane. `scripts/map.test.mjs` checks that every `ConvexError` thrown by `save` in `convex/functions/reports.ts` is sorted as a refusal, and that the write limit is sorted as busy.
