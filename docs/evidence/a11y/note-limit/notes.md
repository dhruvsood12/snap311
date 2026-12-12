# Note field: a key refused at the 500-character limit is announced

Branch `fix/mobile-note-limit-refused`. WCAG 3.3.1: before this, a key past the limit was dropped with no sound.

Final behaviour, at `a14420e`:
- Reaching 500 says "Note is at the 500 character limit." at once (the existing line).
- Each refused key re-arms one timer. A refused key is any key but Backspace, at the limit, with nothing selected.
- 1.5 s after the last refused key, "Note is full at 500 characters. Delete some text to type more." is said.
- There is no repeat gap: a pause after more refused keys gets the line again.
- A change that takes the note below 500 drops a pending line.

## Why the timing changed: TalkBack

On TalkBack, touching the next key interrupts whatever is queued: the key's own echo flushes it. Two earlier timings lost the line in a burst of typing. The logs are TalkBack's own speech requests (`REQ`), utterances (`SAY`, `END` with completed true or false), and the app's probe lines, on the `fixline_pixel` emulator (Android 16, Gboard, TalkBack lift to type).

- `talkback-single-key-3s-pause.txt`, at `1f28a1a` (said at once, then a 3 s quiet gap): one refused key is heard in full, after TalkBack's own "x, x-ray".
- `talkback-before-3s-pause.txt`, the same code with two keys a second apart: the line for "z" is queued, "c"'s echo flushes it, and the 3 s gap mutes "c". Nothing is heard.
- `talkback-before-700ms.txt`, at `1701c6d` (700 ms after the last key, 3 s gap): the keys are a second apart, so the line fires between them and "c"'s echo flushes it. Nothing is heard again.
- `talkback-final.txt`, at `a14420e`:
  - "z" then "c" a second apart: the line is requested 1.5 s after "c" and spoken to the end.
  - A single "v": spoken to the end.
  - "b" then Backspace 0.7 s later: still spoken, which is right here. Gboard had kept the refused letters in its own composing text, so Backspace removed one of those and the note stayed at 500. The drop-below-500 case is covered by the behaviour test in `mobile/scripts/place.test.mjs`.

Gboard reports a refused key as the character before the caret (a space here), as React Native's `setComposingText` path does when the length filter leaves the caret in place. The rule only needs "not Backspace", so this doesn't matter.

For these runs only, `announce()` and `keyOnNote()` printed `[probe]` lines. Those lines aren't committed. The note was filled to 500 with `adb shell input text`, which Gboard turns into real key events.

## iOS Simulator, at `a14420e` (the final timing)

iPhone 17 Pro, iOS 26.3, Expo Go, mock mode, hardware keyboard. `ios-probe-final.txt` has the probe lines, each with a millisecond clock (the last 6 digits of `Date.now()`). Only the note area was captured: `ios-note-final.png`, "500/500" in the full colour.

1. A 544-character paste was cut to 500: "at the limit" at once.
2. "X" refused at 239609: the full line at 241111, 1.502 s later.
3. "A" and "B" together (a burst): one full line at 245226, 1.502 s after "B".
4. "C" refused, then a forward delete straight after (it logs as `Backspace`), taking the note to 499: no line.
5. "D" took it back to 500: "at the limit" at once. "e" refused 18 ms later: the full line 1.503 s after "e". The limit line doesn't hold the refusal back.
6. Select All, then "q": the key arrived with selection 0-500, the note became 1 character, and nothing was said.

A different library photo was picked this time (one taken outside San Francisco). That doesn't affect the note.

## iOS Simulator, at `1f28a1a` (the earlier timing)

iPhone 17 Pro, iOS 26.3, Expo Go, mock mode, hardware keyboard. `ios-probe.txt` is the probe output in order. It has no timestamps, and edits that send no key (pastes, Select All) aren't in it; those, and the timing in steps 3, 4 and 9, are what I saw on screen.

1. A 544-character paste into the empty note was cut to 500 by `maxLength`: "at the limit".
2. "X" at 500: the full line, at once (the earlier timing).
3. "Y" and "z" right after: silent (the old 3 s gap).
4. "W" a few seconds later: the full line again.
5. Select All, then "Q": the key arrived with selection 0-500, nothing was said, and the note became "Q".
6. A paste over "Q" filled it to 500 again ("at the limit"). Forward delete took it to 499 (it logs as a `Backspace` key with selection 1-2).
7. "e": accepted, 500, "at the limit". "f" straight after: silent (the old shared gap).
8. A paste at 500 (refused), then "g" and "k": the probe logged no key for either. That matches React Native's `_textWasPasted` flag (`RCTUITextView.mm:146-149, 216-219`), which only a real text change clears. After a refused paste, refused keys send nothing until the text changes. The final timing doesn't change this.
9. Forward delete, then "m": accepted, "at the limit". "n" more than 3 s later: the full line.

`ios-note-full.png` is the note at step 9: "500/500" in the full colour. It's cropped to the note, so the library photo isn't shown.

Seen but not caused by this change: after a paste that `maxLength` cut short, iOS left the caret at the start of the text.

The rerun on the final timing is above.

## Not checked

- VoiceOver's speech: the Simulator has no VoiceOver. The phone run covers it (`docs/PHONE_RUN.md`, §4 step 13).
