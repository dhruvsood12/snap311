# Touch targets and reflow: Simulator measurements

iPhone 17 Pro Simulator (iOS 26.3), Expo Go, mock mode (no API, no Claude call).
Text size: default (`large`) unless the row says AX5.

## How the sizes were measured

For the shots named `outlines`, `landscape-before` and `landscape-after`, a
temporary 1 pt magenta border was added to the TitleBar Back target and to the
checkbox row. A full-resolution capture (`xcrun simctl io … screenshot`) was
then read pixel by pixel, and each magenta edge's length was divided by 3, the
screen's scale. The border was never committed. Neither was the mock change
that makes the duplicate check fail so the checkbox appears.

| Target | Where | Before | After |
|---|---|---|---|
| TitleBar Back | Result, portrait, default size | 24.0 pt tall | 48.0 pt tall, 149.7 pt wide |
| TitleBar Back | Result, landscape, default size | 24.0 pt tall | 48.0 pt tall |
| Checkbox row | Result, portrait, default size | 48.0 pt (its text wraps to two lines) | 48.0 pt |
| Checkbox row | Result, landscape, default size | about 32 pt (one line of text) | 48 pt |

Back's 12 pt hitSlop is kept. Before, it made the touch area about 48 pt
tall, but the target itself was 24 pt. In portrait the checkbox row already
reached 48 pt because its text wraps. The new minimum matters when the text
fits on one line, as it does in landscape (the app allows landscape).

## Shots

The numbers skip 03: that capture was not committed.

- `ios-01-address-entry-default.jpg`: address entry at the default size. The
  input's focus border measures about 48 pt tall in the screenshot (its style
  sets minHeight 48, up from 44). "Use my location instead" and "Cancel"
  share a row.
- `ios-02-address-entry-ax5.jpg`: the same at AX5. "Cancel" wraps to its own
  line instead of running into the other link.
- `ios-04-result-outlines-before.jpg`, `ios-05-result-outlines-after.jpg`:
  Result in portrait with the outlines, before and after.
- `ios-06-result-ax5-outlines.jpg`: Result at AX5 with the outlines. Back grows
  with its two-line title.
- `ios-07-dupcheck-ax5-retry-overflow.jpg`: found while checking D2. At AX5,
  "Retry check" ran past the card's right edge and touched the label.
- `ios-08-dupcheck-ax5-retry-wraps.jpg`: after the fix, "Retry check" wraps
  under the label inside the card.
- `ios-09-result-default-after.jpg`: at the default size, the label and
  "Retry check" still share one row.
- `ios-11-result-landscape-before.jpg`, `ios-10-result-landscape-after.jpg`:
  landscape with the outlines, before and after. The capture is sideways.
