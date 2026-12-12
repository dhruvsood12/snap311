# Note field: a key refused at the 500-character limit is announced

Branch `fix/mobile-note-limit-refused`. WCAG 3.3.1: before this, a key past the limit was dropped with no sound.

## iOS Simulator, Dec 12 2026

iPhone 17 Pro, iOS 26.3, Expo Go, Metro from the branch in mock mode, with a hardware keyboard (so typed keys arrive the way a Bluetooth keyboard's do). For this run only, `announce()` and `keyOnNote()` printed a `[probe]` line to Metro. Those two lines aren't committed. `ios-probe.log` is the full probe output, in order. It has no timestamps, and edits that send no key (pastes, Select All) don't appear in it. The timing in steps 3, 4 and 9 and those edits are what I saw on the screen while typing.

What happened, step by step (logged: each key and each line said; observed on screen: the rest):

1. A 544-character paste into the empty note was cut to 500 by `maxLength`. "Note is at the 500 character limit." (the existing line).
2. "X" at 500: "Note is full at 500 characters. Delete some text to type more."
3. "Y" and "z" right after: silent, inside the 3 s pause.
4. "W" a few seconds later: the full line again.
5. Select All, then "Q": the key arrived with selection 0-500, nothing was said, and the note became "Q".
6. A paste over "Q" filled it to 500 again ("at the limit"). Forward delete took it to 499 (it logs as a `Backspace` key with selection 1-2).
7. "e": accepted, 500, "at the limit". "f" straight after: refused and silent, because reaching the limit starts the same pause.
8. A paste at 500 (refused), then "g" and "k": the probe logged no key for either. That matches React Native's `_textWasPasted` flag (`RCTUITextView.mm:146-149, 216-219`), which only a real text change clears. So after a refused paste, refused keys are silent until the text changes.
9. Forward delete, then "m": accepted, "at the limit". "n" more than 3 s later: the full line.

`ios-note-full.png` is the note at step 9: "500/500" in the full colour, with "m" inserted and "n" refused. It's cropped to the note, so the library photo isn't shown.

Seen but not caused by this change: after a paste that `maxLength` cut short, iOS left the caret at the start of the text, so a Backspace there deleted nothing (steps 1 to 4).

## Android

Owed: TalkBack on the `fixline_pixel` emulator, typing on the on-screen keyboard. It's held until the Mac's one-minute load is under 15.

## Not checked

- VoiceOver's speech: the Simulator has no VoiceOver. The probe shows `announce()` is called with the right text at the right times; the phone run covers what VoiceOver says (`docs/PHONE_RUN.md`, §4 step 13).
