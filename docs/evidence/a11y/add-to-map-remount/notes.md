# Add to map across the category picker: the save's clock, note and outcome

Branch `fix/mobile-mapsave-clock`, with main `c079c27` merged in (`819380b`). Dec 12 2026.

## How the states were made

Nothing here wrote to the live map, and no model or Claude call was made. This follows the design session's method in `docs/evidence/a11y/add-to-map/notes.md`:

- The app ran on its mock API (no API URL), so "Write my report" wrote a mock report.
- For these runs only, `add()` in `AddToMap.tsx` was edited so `save(draft)` was never called (`grep -c 'save(draft)'` gave 0 while it ran). The fake either never settled, as a stalled save does, or settled as "saved" after 5 s.
- `[probe]` lines logged each tap, each mount of the button (its state, whether it came back, whether it showed the note, and how long after the tap), each `announce()`, each focus move, and when the note was said.
- Afterwards the edit was reverted, and `git diff --quiet HEAD -- mobile/src/components/AddToMap.tsx mobile/src/components/announce.ts mobile/src/components/ui.tsx` exited 0.
- The live map connection was real but read-only. Its address isn't recorded here.

"Change category" opens the picker, which unmounts Add to map. "Cancel" brings it back for the same report. The note is "Can't reach the live map yet. Keep Fixline open, and it's added once the connection is back."

## iOS Simulator (iPhone 17 Pro, iOS 26.3, Expo Go)

`ios-probe-never-settles.txt` (the save never settles):

1. **The clock counts from the tap.** The button came back 1473 ms after the tap. The note was said 8001 ms after the tap, which is 6528 ms after the return. Before this PR the clock restarted at the mount, so the note would have come about 9.5 s after the tap.
2. **A note already said comes back shown and isn't said again.** The button came back with `waiting=true` four times (38 s, 55 s, 48 s and 122 s after a tap), and no note line follows any of those mounts. `ios-note-after-return.png` shows the note and the spinner after one of those returns. It's cropped to the buttons, so the library photo isn't shown.
3. **After the stall point, a returning button waits 1.5 s, past the picker's focus move.** Two returns came after the 8 s point (9144 ms and 25647 ms after the tap). Each time the picker's focus move landed about 270 ms after the mount, and the note followed 1518 ms and 1514 ms after the mount. Before this PR it would have been said at the mount, under that focus move.

`ios-probe-settles-5s.txt` (the save settles as "saved" after 5 s):

4. **A save that lands while the picker is open is heard after the focus move.** Add to map, then Change straight away, then Cancel 7.5 s after the tap. The button came back as saved. The picker's focus move landed 273 ms after the mount, and "Added to the live map." was said 518 ms after that, through Result's `say()` queue. Before this PR it was said at the mount, under the focus move. The fake makes no write; "Added to the live map." is the app's own outcome text.

## Android emulator (fixline_pixel, Android 16, Expo Go)

`android-probe-offline-return.txt`:

5. **An offline return shows the note and says it.** Add to map with the live map connected, then Change, then airplane mode on, then Cancel. The button came back with `waiting=false`, so the note wasn't shown unsaid. The note was then shown and said 1508 ms after the mount. Before this PR an offline return showed the note without ever saying it. My steps were slow, so this return also came after the 8 s point, which re-checks item 3. `android-note-offline-return.png` shows the note.

## Not checked

- VoiceOver's and TalkBack's speech. The probe shows `announce()` is called with the right text at the right time, and after the focus move. TalkBack wasn't run here. The phone run's Add to map steps cover a real save (`docs/PHONE_RUN.md`, §4).
- The settled race between a save settling and the re-render. It's a window of milliseconds, covered by the tests in `mobile/scripts/a11y.test.mjs`.
