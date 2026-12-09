# Map reading order, offline state and load announcement (D3b)

Checked on 2026-12-08 with Expo Go serving this branch.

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

Android and iOS both order sibling views by where they sit on screen, so moving the Summary first in the code alone would not change what TalkBack reads. The map now starts below the summary panel instead of under it. The panel comes first on screen and in the tree, and no pin can hide under the panel while a screen reader still reaches it.

`experimental_accessibilityOrder` in React Native 0.88 sits behind the `enableAccessibilityOrder` feature flag, which is off by default, so it does nothing in Expo Go or in our builds.

## Announcements (4.1.3)

TalkBack, same emulator. "Completed" means TalkBack's log says the utterance finished (`returned true`) and was not cut off.

| Step | Heard |
|---|---|
| Double-tap the Map tab | "selected, MAP, Tab", then "Live map loaded. 7 reports at 5 places." Completed. |
| Airplane mode on, then double-tap the Map tab | "Connecting to the live map…" shows. About 8 s later: "Can't reach the live map. Check your internet connection. The map loads by itself once you're back online." Completed. |
| Airplane mode off | "Live map loaded. 7 reports at 5 places." Completed. |
| The map query fails (see below) | "The live map couldn't load. Something went wrong while loading it. Try again in a moment." Completed. |
| Double-tap Try again | "San Francisco, Heading", then "Live map loaded. 7 reports at 5 places." Both completed. |

The first run spoke the load at once. After Try again, TalkBack moved focus to the heading and cut the load message off (`returned false`). The map and the failure screen now speak 500 ms after the change, the same delay the place card uses after a focus move. Every row above was rerun with that delay.

## How the failure was made

A query error has no switch to flip from the app, so for these shots only, `LiveMap` was edited to throw for three seconds after a reload. The edit was removed before the commit (`grep -c evidence map.tsx` gives 0). In this dev build, Expo shows its own red error log over the screen. It was dismissed for the shots. The small bar at the bottom of `android-03-failed-talkback.jpg` is that log too, and a release build has neither. Try again brought the map back on both platforms.

The offline shots on iOS used Metro with `EXPO_PUBLIC_CONVEX_URL` pointing at a host that does not resolve. The Simulator cannot switch its own network off.

## Files

- `android-01-order-talkback.jpg`: the Map tab after the change. The panel sits above the map.
- `android-02-offline-talkback.jpg`: airplane mode, the offline panel.
- `android-03-failed-talkback.jpg`: the failure screen with Try again.
- `ios-01-map-default.jpg`, `ios-02-map-ax5.jpg`: the Map tab at the default size and at AX5 (iPhone 17 Pro, iOS 26.3). The badge on the "3" pin is clipped at AX5; that is D3c.
- `ios-03-failed-ax5.jpg`: the failure screen at AX5.
- `ios-04-offline-ax5.jpg`, `ios-05-offline-default.jpg`: the offline panel at AX5 and at the default size.

## Not checked

- VoiceOver. It cannot run in the Simulator, so the iOS order rests on the layout, not on a VoiceOver pass.
- A real server error. Only the forced throw above.
- Physical phones.
