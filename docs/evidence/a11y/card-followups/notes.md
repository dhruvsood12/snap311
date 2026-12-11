# Place card follow-ups (F-D3a)

Checked on 2026-12-10 on fixline_talkback (1080×2400) with TalkBack and VERBOSE logging, at 146d8d3, against the live map, which was only read. No +1 was tapped.

## A map tap with a card open

`android-01-card-open-map-mode.jpg`: a card opened from the List, then the Map toggle, so the card is open in Map mode with a strip of map above it.

- Touching the strip with TalkBack on focuses it: `"Google Map"`, `"Double-tap to activate"`.
- Double-tapping it did nothing: the card stayed open, and nothing was spoken. This held with both double-tap timings this emulator accepts (80/120 ms and 30/60 ms). TalkBack's activation on the Google Map view doesn't reach react-native-maps' `onPress`, so a TalkBack user on Android can't close the card from the map. They use Close or Back, as before.
- So the change matters when the map is tapped directly: with no screen reader, with a screen reader's pass-through, or with VoiceOver. `mobile/scripts/card.test.mjs` runs the real `onPress` for each action:
  - with a card open, it clears it and calls `focusBack(null)`, which sends focus to the header;
  - `marker-press` and `callout-press` do nothing;
  - with no card open, it does nothing.

## The +1

Not checked on a device, because a +1 writes to the live map. `mobile/scripts/card.test.mjs` runs the real `add`, `follow` and speech effect and `plusOneProblem`:
- a +1 the map took is remembered;
- a reopened card follows a +1 still saving;
- `ConvexError('report not found')` gives "Report removed", with no Retry;
- a reopen is silent.

## Restored

fixline_talkback was left with:
- TalkBack off;
- log level ERROR;
- the TalkBack package stopped;
- adb reverse removed;
- font_scale 1.0;
- the emulator shut down.

Metro 8086 was stopped.
