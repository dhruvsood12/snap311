# B1 work-group pins, device evidence (PR #203)

Head under test: 1ae22983719738979cbd742fb70d1807be09f934 (feat/v2-b1-group-pins). App: mobile/ (Expo SDK 58) in Expo Go on the iPhone 17 Pro Simulator (F9C88BAE, iOS 26.3), served by a private Metro on port 8091 started from the worktree's mobile/ with `CI=1 EXPO_PUBLIC_API_BASE_URL= EXPO_PUBLIC_CONVEX_URL= ./node_modules/.bin/expo start --port 8091 --offline`. Mock mode: the Result screen shows "Mock data: no model or Claude call"; no Convex client, nothing read or written on the live map, and Add to map was not tapped.

Settings: appearance light (dark for the one dark shot), content size large (default). Both restored at the end. Simulator location was set to 37.7793,-122.4193 (SF City Hall) so the app had a public landmark location (it showed as "400 Van Ness Ave") and was cleared afterwards. A library photo was picked to reach Result; the photo and the address row are cropped out of every committed shot.

## Shots (cropped to the element, then scaled to 1400 px wide with `sips -Z 1400`)
The simulator screen is 1206 px wide, so every shot was scaled up to 1400 px, not down. Measured with `sips -g pixelWidth`: all three files are 1400 px wide (487, 400 and 400 px tall). Read them as enlarged, slightly soft crops, not as native pixels.

- `ios-about-pin-sentence-light-default.png` (item 7): About, step 05, "Adds it to the live map if you choose. Pins are colored by kind of work, 5 groups, each with its own symbol: Streets and sidewalks, Traffic and parking, Water and sewer, Cleanliness, and Other."
- `ios-result-routecard-light-default.png`, `ios-result-routecard-dark-default.png` (item 8): the head of the Result route card for the mock result "Blocked sidewalk". It shows "Routed to", the agency code as plain text ("MTA"), which is not a chip, and the work-group tile: a purple circle with a traffic-signal symbol, next to "SFMTA", "Access/Mobility Services Received" and the group name "Traffic and parking". The tile is a different shade in dark mode (lighter purple with a dark symbol).

## Not covered by the device
Map items 1 to 6 rest on the render tests named in the PR body, not on device shots: with no Convex URL, the Map tab only shows the not-connected state, so pins and place cards cannot appear in mock mode.

## Cleanup
Expo Go terminated, Metro stopped by its PID, simulator location cleared, appearance and content size restored, simulator shut down.
