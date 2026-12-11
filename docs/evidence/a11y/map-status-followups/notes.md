# Live map status follow-ups (F-D3b)

Follow-ups to D3b's map status. When the live map loses its connection after it has loaded, the screen now says so. Before this, the places shown just stopped changing, with no sign on screen and nothing for a screen reader.

- **The notice:** "The live map isn't updating. Places shown may be out of date. They update by themselves once Fixline can connect." It appears when the connection has been down for 8 seconds, under the summary panel, and it is spoken once.
- **The return:** the notice goes once the map has synced again, not just when the socket opens. Then "The live map is updating again." is spoken.
- **The background:** status is read only while the app is in front, so coming back from the background doesn't flash the notice while the app reconnects.
- **The List:** the rows start below the notice while it shows, so none hides under it.
- **Another tab:** places that finish loading while another tab shows are announced once the Map tab is back, and only once.
- **Try again** on the "couldn't load" screen: while offline it waits and says "Still can't reach the live map. Fixline tries again by itself once it can connect.", then tries once on reconnect.

Checked on 2026-12-10 with Expo Go on the Simulator (iPhone 17 Pro, iOS 26.3), at 65d11ed, against the live map, which was only read. To drop the connection, Metro pointed the app at a local relay to the map's backend, and the relay was stopped and restarted. The relay was stopped after the check.

## Losing and getting back the connection

- `ios-01-map-loaded.jpg`: the map loaded through the relay.
- `ios-02-stale-panel.jpg`: 15 seconds after the relay stopped. The notice sits under the summary, and the pins stay on the map.
- `ios-03-stale-list.jpg`: List mode while offline. The first row starts below the notice.
- `ios-04-fresh-list.jpg`: 25 seconds after the relay restarted. The notice has gone, and the List starts right under the summary again.

## Back from the background

- `ios-05-resume-1s.jpg`, `ios-06-resume-5s.jpg`: the app was in the background for 15 seconds, then brought back. At 1 and 5 seconds after its return, no notice shows. The 5-second shot matches `ios-04` pixel for pixel; the two were taken 31 seconds apart.

## Not checked on a device

- The spoken notice and "updating again": the Simulator has no VoiceOver, and TalkBack wasn't run for this change. Their timing (after focus settles, once per drop) is covered by `mobile/scripts/mapstatus.test.mjs` with a fake clock.
- Try again while offline: it needs the map to fail its first load. The wait, the message and the single retry are covered by `mobile/scripts/mapstatus.test.mjs`.
- Android: not run for this change. The notice is a plain view with no touch handling (`pointerEvents="none"`).

## Restored

- The Simulator's text size stayed at "large", and the Simulator was shut down.
- The relay and this branch's Metro were stopped.
