# Map reading order, offline state and load announcement (D3b)

Checked on 2026-12-08 with Expo Go serving this branch, and rechecked on 2026-12-09 after the review fixes (c763e1e).

## Reading order (2.4.3)

TalkBack on the fixline_talkback emulator (Android 16, TalkBack 16.0.0.738667889). Speech comes from TalkBack's VERBOSE log. Each row is one swipe right on the Map tab.

| Before (main at 99a3e95) | After (this branch) |
|---|---|
| Tools (Expo Go's dev button) | Tools (Expo Go's dev button) |
| Google Map | San Francisco, Heading |
| Streetlight out or damaged, 1 report, near 901 Market St, SFPUC | Show places as a list, Button |
| Blocked sidewalk, 1 report, near 1 Dr Carlton B Goodlett Pl, SFMTA | 7 reports · 5 places |
| Damaged or missing traffic sign, 1 report, near 700 Fulton St, SFMTA | Public Works, 4 reports |
| Pothole or street pavement damage, 3 reports, near 1995 Mission St, Public Works | SFMTA, 2 reports |
| Graffiti, 1 report, near 500 Castro St, Public Works | SFPUC, 1 report |
| San Francisco, Heading | Other, 0 reports |
| Show places as a list, Button | Number on a pin = reports within 75 m… |
| | Google Map, then the pins |

`uiautomator dump` lists the nodes in the same order, before and after.

Android orders sibling views by where they sit on screen, so moving the Summary first in the code alone would not change what TalkBack reads. iOS is expected to do the same, but VoiceOver was not run (see Not checked). The map now starts below the summary panel instead of under it. The panel comes first on screen and in the tree, and no pin can hide under the panel while a screen reader still reaches it.

`experimental_accessibilityOrder` in React Native 0.88 sits behind the `enableAccessibilityOrder` feature flag, which is off by default, so it does nothing in Expo Go or in our builds.

## Announcements (4.1.3)

TalkBack, same emulator. "Completed" means TalkBack's log says the utterance finished (`returned true`) and was not cut off.

Rechecked at c763e1e. The emulator was too slow on 2026-12-09 for TalkBack's double-tap timing, so the Map tab was opened with the app's own link (`/--/map`), which shows the tab the same way a tap does.

| Step | Heard |
|---|---|
| Open the Map tab | "Live map loaded. 7 reports at 5 places." Completed. |
| Relaunch on the Report tab, airplane mode on, then open the Map tab for the first time | About 8 s later: "Can't reach the live map. Check your internet connection. The map loads by itself once you're back online." Completed. |
| Touch the offline title, then swipe right twice | "Can't reach the live map, Heading", then "Check your internet connection…", then "REPORT, Tab". The empty map is skipped. |
| Airplane mode off | "Live map loaded. 7 reports at 5 places." |
| Touch the map | "Google Map". With places loaded, the map is back for screen readers. |

Checked at 9841958 and not rerun. The failure screen has not changed since, and the load message after Try again goes through the same code as the first row:

| Step | Heard |
|---|---|
| The map query fails (see below) | "The live map couldn't load. Something went wrong while loading it. Try again in a moment." Completed. |
| Double-tap Try again | "San Francisco, Heading", then "Live map loaded. 7 reports at 5 places." Both completed. |

The first run spoke the load at once. After Try again, TalkBack moved focus to the heading and cut the load message off (`returned false`). The map and the failure screen now speak 500 ms after the change, the same delay the place card uses after a focus move.

## How the failure was made

A query error has no switch to flip from the app, so for these shots only, `LiveMap` was edited to throw for three seconds after a reload. The edit was removed before the commit (`grep -c evidence map.tsx` gives 0). In this dev build, Expo shows its own red error log over the screen. It was dismissed for the shots. The small bar at the bottom of `android-03-failed-talkback.jpg` is that log too, and a release build has neither. Try again brought the map back on both platforms.

The offline shots on iOS used Metro with `EXPO_PUBLIC_CONVEX_URL` pointing at a host that does not resolve. The Simulator cannot switch its own network off.

## Files

- `android-01-order-talkback.jpg`: the Map tab after the change. The panel sits above the map.
- `android-02-offline-talkback.jpg`: airplane mode, the offline panel at c763e1e. TalkBack's focus is on the Report tab after the two swipes. The gear on the panel is Expo Go's own dev button.
- `android-03-failed-talkback.jpg`: the failure screen with Try again.
- `ios-01-map-default.jpg`, `ios-02-map-ax5.jpg`: the Map tab at the default size and at AX5 (iPhone 17 Pro, iOS 26.3). The badge on the "3" pin is clipped at AX5; that is D3c.
- `ios-03-failed-ax5.jpg`: the failure screen at AX5.
- `ios-04-offline-ax5.jpg`, `ios-05-offline-default.jpg`: the offline panel at AX5 and at the default size. It sits at the top, where the summary goes.
- `ios-06-offline-ax5-landscape.jpg`: the offline panel at AX5 in landscape. It ends above the tab bar.

## Review fixes

Two fresh reviews asked for these, and they are in:

- Pins group by the measured size of the map, not the window. The map is now shorter than the screen, so grouping by the window height made the cells too small and let 48 pt pins overlap.
- The offline title is a heading. No summary is drawn while offline, so without it TalkBack's heading navigation found nothing.
- Until the places arrive, the map has no pins and is hidden from screen readers. The offline panel overlaps the map, and Android reads overlapping views by their left edge, so TalkBack reached "Google Map" before "Can't reach the live map".
- The map keeps the summary's place while loading. An earlier fix let it fill the screen until the summary appeared, which made the map jump and the pins regroup on every load.
- A map squeezed to zero height, as can happen in landscape at the largest text size, groups pins by the window size instead of putting every pin in one cell.
- Once the map has said it is offline, the panel stays until the places arrive. A socket that opens and drops no longer swaps the panel and the spinner, which moved TalkBack focus each time.
- A message waiting to be spoken is dropped when the tab loses focus, so "Live map loaded" is not spoken over the Report tab.
- The connection state lives in its own small component, so reconnect attempts do not re-render the map and its pins.
- The offline panel moved from 40% down the screen to the top, so it fits in landscape at AX5.

## Follow-ups, not in this PR

- If the places load while the user is on another tab, the map does not announce them on return. This was already so before this PR.
- Once the places have loaded, losing the connection shows and says nothing. Convex keeps the last result, so the "live" map quietly goes stale. A small "Not live" note on the summary would cover it.
- If Try again is tapped while still offline, before the server has dropped the failed query, the old error is still cached and the failure screen comes straight back. Tapping again once online works.

## Not checked

- VoiceOver. It cannot run in the Simulator, so the iOS order rests on the layout, not on a VoiceOver pass.
- Landscape on Android, and landscape with places loaded on iOS.
- A real server error. Only the forced throw above.
- Physical phones.
