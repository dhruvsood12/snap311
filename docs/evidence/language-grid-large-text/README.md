# U-A2 evidence: the language grid at AX5

iPhone 17 Pro Simulator (iOS 26.3), Expo Go, mock API (no model and no Claude call), Metro from this branch. Location: San Francisco City Hall (simulated). The photo is the validation pothole photo from the README demo set. The iOS photo picker is never captured.

## What went wrong

Launched at AX5, the grid was already one chip a row. The bug needs the text size to change while the app runs:

1. Open the language list at the default text size (three chips a row).
2. Switch Settings to AX5 while the list is open.
3. The labels grow to the 2x cap, but the chips stay three a row, so every label breaks mid-word ("En/gli/sh", "Espa/ñol").

Temporary logging, removed before commit, showed the Dimensions change event arriving at once and Report re-rendering with a font scale of 3.571, so `chipWidth` was already `languageChipFull`. A second re-render (typing in the note) didn't help either. A test style that set `opacity: 0.4` alongside the full-width basis faded the mounted chips but left them three a row. So the new style reached the native view, and only the flex basis was ignored.

The cause is in React Native 0.88's layout code (`node_modules/react-native/ReactCommon`):

- `YogaLayoutableShadowNode::updateYogaProps` marks a changed node with `setDirty(true)`, which keeps Yoga's cached `computedFlexBasis`. Only `markDirtyAndPropagate` clears it.
- `computeFlexBasisForChild` rebuilds a basis that came from `flexBasis` only when that cache is empty (the `WebFlexBasis` experiment is off).
- A basis that comes from `width` takes the other branch, which is worked out again on every layout.

So a mounted chip kept its cached 30% basis while its text grew. The chips now size by a percentage `width` with the same 30%, 45% and 100% rules and the same 1.3 and 1.75 thresholds. The new guard in `mobile/scripts/a11y.test.mjs` fails on any `flexBasis` under `mobile/src` that isn't a fixed number of points (a percentage, a ternary or a variable), and fails on the old code.

## Shots

All four keep the list open and change the text size in place, with no remount.

| File | Text size | Chip frames from the accessibility tree |
|---|---|---|
| before-ax5-switched-while-open.jpg | Default, then AX5, old code | 214 wide, three a row, 248 and 177 tall (labels split mid-word) |
| after-default-three-a-row.jpg | AX5, then default | 214 wide, three a row, 86 tall |
| after-ax5-switched-while-open.jpg | Default, then AX5 | 663 wide, one a row, 104 to 105 tall (one line each) |
| after-xxxl-two-a-row.jpg | AX5, then XXXL | 326 wide, two a row, 86 tall |

Also checked in the Simulator with the fix, by the accessibility tree: default to XXXL (two a row), XXXL to AX1 (one a row), AX1 to AX5 (one a row), and closing and reopening the list at AX5 (one a row).

Not tested: a physical iPhone, and Android. Android runs the same layout code, but Expo's default Android setup leaves `fontScale` out of `configChanges`, so a text size change there probably recreates the activity and remounts the screen, and this bug may not happen there. A percentage basis also went stale when the container width changed, such as on rotation; the width basis covers that too, but rotation wasn't tested.
