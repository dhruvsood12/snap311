# Photo cache cleanup, device check

Head under test: 7bf66ed. This run predates the name-only journal (entries are now bare file names) and the Android guard, so the journal contents described below are the old form, and no Android behaviour is covered by it. Expo Go on the iOS 26.3 simulator (iPhone 17 Pro), own Metro on 8091 with `--offline`, the Convex URL empty, a library photo, simulator location set to a fixed point and cleared afterwards. Classified runs used the app's built-in mock (no API base URL). The error runs pointed the API base URL at a closed local port. No report was saved, posted or filed. Only names and sizes were read; no image was opened.

## Where the library pick lands

Under Expo Go, `Paths.cache` is `Library/Caches/ExponentExperienceData/@anonymous/<project>/`, but the picker copy lands in the shared folder. Full path relative to the app container:

`Library/Caches/ImagePicker/<UUID>.jpg`

Example from this run: `Library/Caches/ImagePicker/2ABA8352-BEEE-4EF6-9FE1-75B5D9317A42.jpg`. The picked URI is recorded at pick time in `Documents/ExponentExperienceData/@anonymous/<project>/picked-photos.json` (URIs only at 7bf66ed, on iOS; the journal now stores bare file names). Only that one exact journaled file was stat-ed; the shared folder was never listed. The resized JPEG goes to the scoped `.../ImageManipulator/` folder inside `Paths.cache`.

## Run 1: classified result, then back

| Step | Journaled picker file | Scoped ImageManipulator |
| --- | --- | --- |
| Before the pick | journal empty | empty |
| After the pick, on the capture screen | present, 275349 bytes, `2ABA8352-BEEE-4EF6-9FE1-75B5D9317A42.jpg` | empty |
| On Result | present, 275349 bytes | 247853 bytes, `A8233C7A-D0DC-445D-AEF1-A5322C45FEAC.jpg` |
| After Back | gone (`absent`), journal empty | empty |

The capture screen after Back is back to its first-open state: "Photograph a street problem", Take photo and Choose photo, a disabled Identify, "Take or choose a photo first" (screenshot `a-reset-after-classified.png`).

## Run 2: error, then "Back to the photo"

| Step | Journaled picker file | Scoped ImageManipulator |
| --- | --- | --- |
| After the pick | present, 275349 bytes, `701D021F-10C8-4E0B-B517-B2C0089AAD90.jpg` | empty |
| On the error Result | present, 275349 bytes | 247853 bytes, `CFB02889-4152-4AED-9A40-BE13E43EC724.jpg` |
| After "Back to the photo" | present, 275349 bytes | empty |

The capture screen after "Back to the photo" is intact: the photo, the location row ("Phone 37.7749, -122.4194", "Van Ness"), the report language, the empty note and an enabled Identify with "Photo and location ready". Read from the accessibility tree. A screenshot is not committed because it would show the library photo.

## Run 3: Expo Go killed while Result is up

| Step | Journaled picker file | Scoped ImageManipulator |
| --- | --- | --- |
| On the error Result (second Identify) | present, 275349 bytes, `701D021F-10C8-4E0B-B517-B2C0089AAD90.jpg` | 247853 bytes, `0F82C064-9D5C-44D1-9AED-2E4D4A8F5AAC.jpg` |
| After `xcrun simctl terminate` | present, 275349 bytes | 247853 bytes |
| After relaunch (start-up sweep, observed on iOS only) | gone (`absent`), journal empty | empty |

A direct stat of both picker names from runs 1 and 3 after the relaunch reported `absent`. iOS accepted every delete; nothing was refused.

## Not verified

- Expo Go on Android (where its picker copy lands) was not looked at: no emulator run.
- A standalone build, where `Paths.cache` is `Library/Caches` and `ImagePicker/` falls inside it, was not run.
- A real device was not run. The simulator resolves no `/var` to `/private/var` symlink; the sweep compares the keep list and held photos by file name, not by full URI, so a differently spelled path cannot get a live photo swept.

## Files that stay until the next pick or a cold start

A picker copy from an error, a Cancel, or a pick that is never identified stays in the cache until the next pick (the discard and sweep that follow it) or the next cold start (the start-up sweep through the journal). Only a classified result deletes the picker copy when Result closes.
