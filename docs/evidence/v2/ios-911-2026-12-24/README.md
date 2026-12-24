# The 911 warnings and the map on the iPhone Simulator and an Android emulator

Five sessions for #332. Parts 1 to 4 ran on an iPhone Simulator, parts 4 and 5 on an Android emulator:
- **[Part 1](#part-1-the-911-warnings), the 911 card (#304, #305) and the late 911 alert (#317), at `5f025f9`:** every row passed on its first try. The camera row isn't here, because the Simulator can't show it.
- **[Part 2](#part-2-the-map-pins-and-the-demo-places), the map pins (#318) and the demo places (#333), at `4d2f086`:** each pin that was tapped opened its own card, and a tap just above one opened nothing, which is right. The demo places read as they should. The session also found a fault, #335: with the key open, a place card covers the whole map.
- **[Part 3](#part-3-the-key-fold-and-the-bubble), the fix for #335 and the last question about #318, at `6ed966c`:** the key folds and the map stays in view. No bubble shows over a tapped pin.
- **[Part 4](#part-4-the-request-headers-and-the-911-rows-again), at `6ed966c`:** the app looked like no website to the server, on iOS and on Android (#322). Rows 1 and 4 of part 1 passed again on this version.
- **[Part 5](#part-5-the-late-alert-and-talkback-on-android), Android:** the late 911 alert came up twice the first time (#317). That is fixed, and with the fix it came once, also after Android had paused the app. TalkBack read the title of the Call 911 card (#305).

**The version number:** all of these checks ran while About still said v2.0.0. The number was changed to 2.0.1 afterwards, and nothing else in the app's code changed with it. After that came one more change in the app, the fix in [part 5](#part-5-the-late-alert-and-talkback-on-android). Then the design session (Claude) looked at About in the iPhone 17 Pro Simulator, in light mode, on December 24, 2026, between 12:25 and 12:34 UTC, at `b7bb576` with one change, the photo time limit of 180 seconds. The last paragraph of About ends with "v2.0.1" (`about-version.png`).

<img src="about-version.png" width="200" alt="The end of the About screen in the iPhone Simulator, in light mode. The last paragraph names the data sources, says that Fixline isn't affiliated with any city or 311 service, and ends with v2.0.1.">

## Part 1: the 911 warnings

| | |
|---|---|
| **App** | `5f025f9f63f50df777da6efb497778ee85682c60`, in Expo Go. Every file was compared with git first |
| **Device** | iPhone 17 Pro Simulator, iOS 26.3 |
| **When** | First row 2026-12-23T23:56:53Z, last row 2026-12-24T00:24:24Z |
| **Who** | A Claude agent, not a person |

### How to read this
- **The emergency answers were made up.** A small local server gave them in place of Claude. Claude was never called. Nothing was filed with a city or saved to the live map.
- **Some answers were held back and released by hand,** so that they arrived at the moment a row needs. Rows 6, 7 and 8 used a fixed delay instead: 10, 3 and 3 seconds.
- **The rest was real:** the image model ran on the Mac, and the check for open reports read San Francisco's public data. The server's code was older than the app's, at `45e3868`.
- **Neither *Call 911* nor *In danger? Call 911* was ever pressed.**
- **Clocks in the pictures:** the status bar was set to 9:41. The time in the title bar is the Mac's own, 5.5 hours ahead of UTC.

**What the Simulator can't show:** anything VoiceOver says, the alert over the camera, how a real iPhone pauses an app in the background, and what *Call 911* does.

### The card on the Result screen
"Time" is when the made-up answer was sent, in UTC.

| Row | What was done | What was seen | First try | Time | Picture |
|---|---|---|---|---|---|
| 1 | The warning came while the category list was open | The list closed. The card was on screen with its title, *Call 911* and the description | Yes | 23:56:53 | `row01-list-open.png`, `row01-card.png` |
| 2 | The accessibility tree was read within 0.35 s of that answer, and again 2 s later | No control was marked disabled in either. In the first one the page was still scrolling, and *Call 911* wasn't on screen yet | Yes | 23:56:53 | |
| 3 | As row 1, with another category highlighted but not confirmed | The card came, and the category stayed the pothole | Yes | 00:11:23 | |
| 8 | *Back* after 2 s on the card | No alert | Yes | 00:13:59 | |
| 10 | As row 1, in dark mode, and at the largest text size | Nothing was cut off. At the largest text, all of *Call 911* was on screen without scrolling | Yes | 00:12:04, 00:12:53 | `row10-card-dark.png`, `row10-card-largest-text.png` |
| 13 | The app was sent to the background, the answer came, and the app was opened again | The card was there, with no alert | Yes | 23:58:07 | |
| 14 | Control Center was opened just before the answer, and in a second run about 0.3 s after the card | The card was there after closing it, with no alert | Yes, both | 23:59:07, 00:00:01 | |

`row10-card-dark.png` says "Illegal posting or flyer" with 0.00, because the category had been changed by hand to get a new report from the same photo.

### The late alert, after leaving the Result screen

| Row | What was done | What was seen | First try | Time | Picture |
|---|---|---|---|---|---|
| 4 | *Back* before the answer came | One alert on Report, with *Close*, then *Call 911* as the main button. After *Close*, the screen was the same, pixel for pixel, as before the alert | Yes | 00:00:55 | `row04-alert.png` |
| 5 | The answer came while a note was being typed for the next photo | The alert came over the note. The note was whole, and typing went on where it had stopped | Yes | 00:23:14 | `row05-alert-over-note.png` |
| 6 | *Back*, then out of the app. The answer came while it was away | The alert was there on opening the app. Left unanswered, it was there again after leaving and opening once more. Nothing came after *Close* | Yes | 00:02:05 | |
| 7 | A swipe back within the card's first second | The alert | Yes | 00:03:42 | |
| 9 | As row 4, with an answer that is no emergency | Nothing showed | Yes | 00:24:24 | |
| 10 | As row 4, in dark mode | The alert, easy to read | Yes | 00:16:43 | `row10-alert-dark.png` |
| 11 | *Back* and the answer at almost the same moment, five times | The card alone three times and the alert alone twice. Never both, never neither | Yes, all five | 00:17:47 to 00:21:38 | |
| 12 | The answer came while the photo picker was open | The alert came over the picker. After *Close*, the picker was still there | Yes | 00:04:49 | |

Rows without a picture look like row 1's card, row 4's alert or an empty Report screen. In rows 7 and 11 the alert was the same as row 4's, pixel for pixel. Row 12 has no picture because the picker shows other photos.

### Noticed on the way, not about a warning
- **Swiping back with the category list open** closes the list and stays on Result, as it should (#305), but the Report screen slides in for about half a second first. The *Back* button doesn't do that.
- **Once Result is scrolled,** the photo lies over the *Back* button in the accessibility tree. VoiceOver may then say "Your photo" where the arrow is. That needs a real phone.

## Part 2: the map pins and the demo places

| | |
|---|---|
| **App** | `4d2f0867c276a01daaee1158366e051d29b68b7b`, in Expo Go, with made-up places on the map |
| **Device** | iPhone 17 Pro Simulator, iOS 26.3 |
| **When** | 2026-12-24, 03:55Z to 04:17Z |
| **Who** | A Claude agent, not a person |

**How to read this part**
- **The places are made up:** 15 of them, two marked as demo. The copy differs from the commit in one file, `mobile/src/live.ts`, which takes its places from one added file. It has no address of the live map, so it could neither read nor write there.
- **It counts for `e263803` too,** the live map's other version. In the app, the two differ in one sentence of the privacy text.
- **The Mac was busy:** a load average of 95 at the start and over 700 later. Taps still worked, but one of them never arrived and was sent again (row C). No photo was opened, because a photo had failed twice under such a load at 03:13Z.
- Neither *+1* nor *Report it too* was pressed.

### The four pins
All with the key closed, except the first line.

**This session couldn't show that no bubble appears over a tapped pin:** every pin tapped here was behind its card in the next frame. Part 3 shows it, with a pin that stays in view.

| Row | What was done | What was seen | First try | Picture |
|---|---|---|---|---|
| A, key open | A tap on a pin in the middle of the map | The right card, but it covered the whole map: **#335**, seen in both of two tries | The card yes, the map no | `map-summary-key-open.png`, `map-card-key-open.png` |
| A | The same pin | The right card, with the map above it | Yes | `map-card-key-closed.png` |
| B | A tap on a pin that the map's right edge cut into | The right card. The map slid 4.7 points to the left | Yes | |
| C | A tap just above a pin | The map took the tap: no card, and no pin selected. A tap on the pin itself then opened its card | Yes. The tap on the pin was sent twice | |
| D | Two pins 30 points apart, one above the other, each tapped once | Each opened its own card | Yes | `map-two-pins-close.png` |

### The demo places (#333)

| Where | What was seen | Picture |
|---|---|---|
| The summary | "53 reports in 15 places, 4 of them demo". With only the demo places: "4 demo reports in 2 places" | `map-summary-key-open.png` |
| The key | It starts with "Demo reports are made up to show how the map works." | `map-summary-key-open.png` |
| A demo and a real report of the same kind, 44 m apart | One ring from far away, named "2 reports in 2 places nearby, 1 of them demo. Zoom in". Closer up, two pins and not one, named "1 demo report" and "1 report". The pins look the same | `map-demo-beside-real.png` |
| The card of several demo reports | "3 demo reports within 160 m", then "These are demos. Fixline made them up to show how the map works." This place has two +1, and the card doesn't say so | `map-demo-card-several.png` |
| The card of one demo report, light and dark | "1 demo report", then "This is a demo. Fixline made it up to show how the map works." | `map-demo-card-single.png` |
| Both demo cards | No +1 button, no *Report it too*, and nothing about filing with the city | |
| The real card beside the demo one | Both buttons and the line about +1, and no word about a demo | `map-real-card.png` |

### Noticed on the way
- **A chosen place's pin sits behind its own card,** both after a tap on the pin and after choosing the place in the list and pressing *Map*.
- **At the edge,** the slide is measured from the pin's own frame, which is 32 points wide, and not from the 48 points that take the tap. The number on the pin was still partly cut off afterwards.
- **Once the list is scrolled,** its rows lie over *Map* and *Show key* in the accessibility tree, as the photo does over *Back* in part 1.

## Part 3: the key fold and the bubble

| | |
|---|---|
| **App** | `6ed966ca6638ea332402372b670cb6db8c5c772f`, in Expo Go, with the same made-up places as in part 2 |
| **Device** | iPhone 17 Pro Simulator, iOS 26.3 |
| **When** | 2026-12-24, 05:13Z to 05:19Z |
| **Who** | A Claude agent, not a person |

The Mac was busy again, with a load average of 198 at the start. No photo was opened. One *Close* never arrived and was sent again.

### The key fold (#335)
At normal text size, in light mode.

| What was done | What was seen | First try | Picture |
|---|---|---|---|
| A tap on a pin with the key open, the same pin as in part 2 | The card opened and the key folded. The totals and *Show key* stayed, and 173 points of map were left above the card. The fix asks for at least 72 | Yes | `fold-card.png`, before the fix: `map-card-key-open.png` |
| A second pin, with that card still open | Its card replaced the first one, and the key stayed folded | Yes | `fold-second-pin.png` |
| *Show key* with a card open | The key opened and the card stayed. No map was left, and the last line of the key was cut off | Yes | `fold-show-key.png` |
| *Close* after that | The key was open, as before the first tap | Yes | `fold-closed.png` |
| A card opened and closed again, without touching the key | The key was open again | Yes | |
| *Show key*, then *Hide key*, then *Close* | The key stayed closed | Yes | |
| A demo card, with the key open before the tap | The key folded, with 215 points of map above the card | Yes | |

**The pins jump when the key folds:** the map grows by 143 points, and every pin moves up by 71 points from one frame to the next, without an animation. The design review, also by a Claude agent, saw the pictures and the film, approved the fix as it is and accepted the jump for v2.0.1.

**The cut-off last line can be read:** the key scrolls while a card is open (`fold-key-scrolled.png`, seen at 06:16Z in the session of part 4).

### No bubble over a tapped pin (#318)
A pin near the top of the map, which stays in view above its card, was tapped three times and filmed: with the key closed, with the key open, and with another card open. Each time, its black ring and the card came up in the same frame, and nothing else showed over the pin. `fold-second-pin.png` shows it at rest. The film of the first tap was checked every thirtieth of a second for half a second after the card came up, and every tenth of a second for another second. The other two were checked every tenth and every twentieth of a second.

## Part 4: the request headers and the 911 rows again

| | |
|---|---|
| **App** | `6ed966ca6638ea332402372b670cb6db8c5c772f`, in Expo Go |
| **Server under test** | The same commit, on the Mac, without a key for Claude or for the live map |
| **Devices** | iPhone 17 Pro Simulator, iOS 26.3. Then an Android 16 emulator |
| **When** | 2026-12-24, 06:10Z to 06:24Z |
| **Who** | A Claude agent, not a person |

### The 911 rows on this version
Run on the plain app with its own photo limit of 15 seconds, on the iPhone Simulator. The emergency answers were made up, as in part 1, and nothing that names 911 was pressed.

| Row | What was done | What was seen | First try | Time | Picture |
|---|---|---|---|---|---|
| 1 | The warning came while the category list was open | The list closed. The whole card was on screen: title, *Call 911*, description. *Back* afterwards brought no alert | Yes | 06:13:55 | `spot-list-open.png`, `spot-card.png` |
| 4 | *Back* before the answer came | One alert on Report, with *Close*, then *Call 911* as the main button. After *Close*, the screen was the same, pixel for pixel, as before the alert | Yes | 06:14:59 | `spot-alert.png` |

### Does the app ever look like a website? (#322)
The server refuses requests that a browser sends from another website. It knows them by two headers, `Origin` and `Sec-Fetch-Site`, so the app must never send either. A small local server between the app and the server under test wrote down the **names** of the headers, never a value. Before the app was opened, the check was seen working: with another website's `Origin`, `/classify`, `/context` and `/map/save` answered 403, and so did `/context` with `Sec-Fetch-Site: cross-site`.

**Neither header came with any request that was seen, on either platform:**

| Request | Answer | Names on iOS | Names on Android |
|---|---|---|---|
| `POST /classify` | 200 | Host, Content-Type, Connection, Accept, User-Agent, Content-Length, Accept-Language, Accept-Encoding | Accept-Encoding, Content-Type, Content-Length, Host, Connection, User-Agent |
| `GET /context` | 200 | Host, Accept, Accept-Language, Connection, Accept-Encoding, User-Agent | Accept-Encoding, Host, Connection, User-Agent |
| `POST /report` | Made up, by the small local server | As `/classify` | As `/classify` |
| `POST /map/save` | 503, the server has no map | As `/classify` | As `/classify` |

*Add to map* was pressed once on each platform. The app then said "Couldn't add this to the live map. Try again, or copy it and file it on sf311.org." (`header-save-ios.png`, `header-save-android.png`). The report in these pictures says "Written by Claude (AI)", but it was made up: Claude was never called.

**The app has two more requests, which weren't seen:**
- `POST /map/confirm`, which *+1* sends. Nobody pressed it. In the code it goes through the same function as `/map/save`.
- `GET /jurisdiction`. The app has the code for it, but no screen of this version calls it.

**The copy used for this check, on both platforms.** On iOS, the headers of `/report` were read during the 911 rows, so on the plain app. The rest was run on the copy with the made-up places of part 2, without which *Add to map* doesn't show, and with one more change: the photo time limit was 180 seconds instead of 15, because the Mac was busy. The longer limit wasn't needed in the end, because each photo was identified within a few seconds. This copy was compared with the one from part 2, every file, packages included:

```text
37413 files compared, 1 changed, 0 added
  mobile/src/photo.ts
    -const PREPARE_TIMEOUT_MS = 15_000;
    +const PREPARE_TIMEOUT_MS = 180_000;
```

**The emulator's location permission:** Expo Go had location access denied there, left from an earlier test, so the app found no place for the photo. It was granted with adb for this check and set back to denied afterwards, but only half of that lasted. The emulator was switched off seconds later, before Android had written the change to disk. Started from its saved state, as for this check, it shows the permission denied. After a cold start it still shows it granted, seen at 06:52Z. Google's Location Accuracy service was declined.

**Not a store build:** both ran in Expo Go, whose network code belongs to Expo Go.

### Noticed on the way
- **On a scrolled Result, a touch on *Back* finds the photo in the accessibility tree,** on the arrow as well as in the middle of the button. A real tap on the arrow went back both times. An unscrolled page and a real VoiceOver weren't looked at.

## Part 5: the late alert and TalkBack on Android

| | |
|---|---|
| **App, without the fix** | `6ed966ca6638ea332402372b670cb6db8c5c772f`, in Expo Go. Until 14:09Z it was a copy with one change: the photo time limit was 180 seconds instead of 15, because the Mac was busy. Row A5 ran on the plain app |
| **App, with the fix** | `995df58d7a657b110422bb5708520b2ab309b156`, in Expo Go, plain. All 158 of its files were compared with git first. Only the row at 14:06Z ran on the copy with the longer photo limit. The commit after `995df58`, `63d6038`, changes one test file and nothing in the app |
| **Device** | Android 16 emulators, without a window. The late alert: started from the saved state at 13:35Z, 14:03Z and 14:35Z, the last time without sound. TalkBack 16.0: another one, started cold at 14:13Z |
| **When** | 2026-12-24, 13:41Z to 14:50Z |
| **Who** | A Claude agent, not a person |
| **Load on the Mac** | Load averages over one, five and fifteen minutes: 16.5, 24.7 and 62.7 at 13:40Z, 31.2, 33.6 and 39.6 at 13:58Z, 16.2, 20.2 and 29.0 at 14:08Z, 14.2, 15.7 and 20.0 at 14:47Z. Other work was running on the Mac |

The emergency answers were made up, as in part 1. Claude was never called, and nothing that names 911 was pressed. After each start from the saved state, Android's Bluetooth service crashed once before the first row. Fixline doesn't use it.

**The emulator ended by itself three times,** at 14:00:09Z, 14:09:59Z and 14:22:01Z, each time with no warning asked for and none on the screen: twice while a photo was being chosen for the next row, and once after the TalkBack check. All three crash reports show it waiting for the Mac's sound device. The last start, without sound, ended as planned.

**Three earlier starts of the emulator that day ended before the first row,** while other work was running on the Mac. The app was at `6ed966c` each time, and no alert had been asked for, so none of them is a result. Times in UTC:

| Started | How | Ended | What ended it | Not recorded |
|---|---|---|---|---|
| About 06:42:25 | From its saved state, with a window, and the app with its own photo limit of 15 seconds | 06:48:57 | Android's message "Google Play services isn't responding", first seen at 06:48:26 | The load at the start, why Expo Go had closed the app's page at about 06:46, and the emulator's own log line for the saved state |
| 06:48:59 | Cold, with a window, and the same app. Android took 133 seconds to start | 06:55:43 | The emulator stopped answering. A question to it first got no answer at 06:54:42 | Why it stopped, whether the app opened, and whether Android showed a message |
| 12:11:34 | Cold, without a window, and the copy with the longer photo limit | 12:17:59 | Android's log had nine entries for programs of its own that weren't responding, one of them System UI, and the message "System UI isn't responding" lay over the app (seen at 12:17:31) | |

### Without the fix: the alert came twice
At `6ed966c`. A late alert is the one that comes when the resident has already gone back (#317).

| Row | What was done | What was seen | Time | Picture |
|---|---|---|---|---|
| A1, the first warning after the app was opened | *Back* before the answer came | **Failed.** The words, their order and the buttons were right, with *Close* on the left and *Call 911* on the right. But the app had opened **two identical alerts**, 70 ms apart. On the screen they looked like one | 13:41:10 | `android-first-alert.png` |
| A2 | Android's own back button. Then *Close*, out of the app and back in | **Failed.** Android's back button closed neither, which is right. *Close* closed the one on top, and the other lay underneath. It was still there after going out of the app and back in | 13:41:22 to 13:41:38 | `android-second-alert.png` |
| A1, once more after opening the app anew | The same as the first time | **Failed again.** Two alerts, 80 ms apart | 14:08:25 | |
| A1, later in the first app run | *Back* before the answer came | One alert. After *Close*, nothing came back | 13:46:05 | |
| A3, five times | *Back*, then out of the app at the moment the answer came | One alert on coming back, every time. After *Close*, nothing came back. Four of the five count (below) | 13:47:47 to 13:55:59 | |
| A4 | *Back*, then out of the app. The answer came 5.04 s after Android paused it | One alert on coming back. After *Close*, nothing came back | 13:58:04 | |
| A5, the first warning after opening the app anew | With the alert open, out of the app and back in | **Failed.** Two alerts, and still two after coming back. *Close* had to be pressed twice | 14:48:41 | |

So the first warning came twice in each of the three app runs where it was looked at. A3 and A4 ran later in the first of them, and later warnings in it came once.

**The pictures don't show how many alerts there are.** The number comes from Android's own list of windows. Lines of the count, from the device agent's log. A time with a Z is UTC, and the others are the Mac's own, 5.5 hours ahead. "late" is the app with the fix, "plain" the one without it:

```text
14:39:37Z | late-a1 | 20:09:18.471 POST /report answered here, emergency, after 2.75s -> 200 | before: alert windows: 0 (all of the app's windows, top first: 3b1b046 ) | after: alert windows: 1 (all of the app's windows, top first: a624b5c 3b1b046 ) | 15 s later: alert windows: 1 (all of the app's windows, top first: a624b5c 3b1b046 )
14:41:43Z | late-a5 | open: alert windows: 1 (all of the app's windows, top first: ef25e2f 3b1b046 ) | home and back: alert windows: 1 (all of the app's windows, top first: 2ba42a2 3b1b046 ) | 15 s later: alert windows: 1 (all of the app's windows, top first: 2ba42a2 3b1b046 )
14:49:01Z | plain-a5 | 20:18:41.343 POST /report answered here, emergency, after 4.20s -> 200 | before: alert windows: 0 (all of the app's windows, top first: fa75aed ) | after: alert windows: 2 (all of the app's windows, top first: 382235f 2d6bd80 fa75aed ) | 15 s later: alert windows: 2 (all of the app's windows, top first: 382235f 2d6bd80 fa75aed )
14:49:27Z | plain-a5 | open: alert windows: 2 (all of the app's windows, top first: 382235f 2d6bd80 fa75aed ) | home and back: alert windows: 2 (all of the app's windows, top first: 2ca89cf 2d6bd80 fa75aed ) | 15 s later: alert windows: 2 (all of the app's windows, top first: 2ca89cf 2d6bd80 fa75aed )
```

<img src="android-first-alert.png" width="200" alt="The Report screen on Android, darkened, with an alert over it: Possible emergency. What you sent earlier looks dangerous. If anyone is in danger, call 911. Close is on the left and Call 911 on the right.">
<img src="android-second-alert.png" width="200" alt="The same alert, still on the screen after Close was pressed once.">

### The cause and the fix
- **The cause, confirmed on the emulator:** the first use of React Native's `AppState` after the app is opened creates its native part, and that reports "active" at once, although nothing has changed. The app took this for a return, and asked for the alert a second time. At 14:06Z and 14:08Z, in one run of the emulator, two copies of the app were each opened anew, without opening the Map tab, which uses `AppState` too. The copy with the fix opened one alert, and the copy without it two. The fix in that copy is the same code, byte for byte, as in the commit below.
- **On the iPhone** the app has stopped listening by then, and in rows 4 and 6 of part 1 nothing was left after *Close*.
- **The fix:** `995df58`. The app asks for the alert again only if it has really been away since the warning arrived. 8 of the 64 tests for this alert fail on the code before the fix, and all 64 pass with it at `63d6038`.
- **The review:** a Claude agent who didn't write the fix found no order of events in which it loses a warning. They read React Native 0.88.1's source and ran the app's real code for this alert in a model of both phones that they had written. The model lost no warning with the fix. With 11 versions broken on purpose it did in 9, and the other two can't lose one. They also compared the code before and after the fix for the iPhone, on the Mac: it did the same in all 1,048,576 orders of six events, from four starting states. They asked for two more tests, which are in `63d6038`.
- **What that model can't show:** a real phone's timing, a phone maker's own Android, a phone that closes the app, and screen readers. A warning can still be missed if Fixline isn't open when Claude answers, and two alerts can still come up in rarer cases ([STATUS](../../../STATUS.md#known-limitations)).
- **This fault is in no release.** v2.0 doesn't have the late alert (#325 brought it), and the fix was made before v2.0.1.

### With the fix: once
At `995df58`, but for the first line, which ran on a copy of `6ed966c` with the same fix. The other five ran in one app run, opened anew at 14:37Z, without opening the Map tab. Every row passed on its first try.

| Row | What was done | What was seen | Time | Picture |
|---|---|---|---|---|
| A1 on the copy, the first warning after the app was opened | *Back* before the answer came | One alert. After *Close*, nothing came back | 14:06:29 | |
| A1, the first warning after the app was opened | *Back* before the answer came | One alert on Report, with *Close* on the left and *Call 911* on the right, and still one 15 s later. After *Close*, nothing came back | 14:39:18 | `android-a1-alert.png` |
| A5 | With the alert open, out of the app and back in, without closing it | One alert before, one after coming back, and still one about 15 s later. After *Close*, nothing came back | 14:40:58 | `android-a5-alert.png` |
| A3 | *Back*, then out of the app at the moment the answer came | One alert on coming back. The answer had come 0.668 s after Android paused the app, and 0.786 s before it stopped it. After *Close*, nothing came back | 14:43:02 | `android-a3-alert.png` |
| A2 | Android's own back button while the alert was up. Then *Close*, out of the app and back in | The back button didn't close it. After *Close* nothing came back, also not after going out of the app and back in | 14:44:31 | `android-a2-alert.png` |
| A4 | *Back*, then out of the app. The answer came 5.031 s after Android paused it | One alert on coming back. After *Close*, nothing came back | 14:46:50 | `android-a4-alert.png` |

<img src="android-a1-alert.png" width="200" alt="With the fix: the Report screen on Android, darkened, with an alert over it: Possible emergency. What you sent earlier looks dangerous. If anyone is in danger, call 911. Close is on the left and Call 911 on the right.">
<img src="android-a5-alert.png" width="200" alt="The same alert over the Report screen on Android, after leaving the app and coming back with the alert open.">
<img src="android-a3-alert.png" width="200" alt="The same alert over the Report screen on Android, on coming back. The answer had come while Android had the app paused.">
<img src="android-a2-alert.png" width="200" alt="The same alert over the Report screen on Android, before Android's back button was pressed.">
<img src="android-a4-alert.png" width="200" alt="The same alert over the Report screen on Android, on coming back. The answer had come 5 seconds after leaving the app.">

**What A3 is for:** React Native drops an alert that is asked for while Android has the app paused, so the app asks again when it comes back. That Android drops it is still known only from React Native's source, because nothing was run without the code that asks again. What this session showed: when the answer came while Android had the app paused, the alert was there on coming back.

**When the answer came in A3.** Android's own event log gives the moment it paused and stopped the app, and the small local server's log gives the moment of the answer. A try counts only if the answer fell between the two by more than the error in comparing the two clocks. That was at most 0.02 s.

| Try | Answer after the pause | Stop after the pause | Counts |
|---|---|---|---|
| Without the fix, 1 | 0.228 s | 1.360 s | Yes |
| Without the fix, 2 | 0.105 s | 2.799 s | Yes |
| Without the fix, 3 | 1.037 s | 1.642 s | Yes |
| Without the fix, 4 | 0.005 s before it | 1.368 s | No |
| Without the fix, 5 | 0.751 s | 1.596 s | Yes |
| With the fix | 0.668 s | 1.454 s | Yes |

**Where the tables say that nothing came back,** the screen was looked at twice, at least 15 seconds apart. In between, the app went to About and back to Report, which shows that it still answered.

### TalkBack and the title of the Call 911 card (#305)
This ran at 14:19Z on a test copy of the app, named "Fixline TEST", made from `6ed966c` with eight edits in five files. The copy can't call anyone, and it answers *Write my report* with a made-up emergency after 12 seconds. The fix for the second alert wasn't in it. It doesn't touch the card.

**TalkBack read the title once and whole when the card came,** at the first try, and then said "Heading". The title is "Possible emergency. This looks dangerous. Call 911."

**Both TalkBack and the app had put the focus on it.** TalkBack came first: the button it stood on was gone, so it chose the title by itself. The app's own move came about a tenth of a second later. So the title would probably have been read without that move too, and this check doesn't show what the move does alone.

The line had been asked for once before, and was replaced after 12 ms, before its first word, so nobody would hear it twice. From TalkBack's own log, at the most detailed level, in the emulator's local time (14:20:02Z to 14:20:08Z):

```text
12-24 19:50:02.998 V/talkback: SpeechControllerImpl( 3028): Speaking fragment text="Possible emergency. This looks dangerous. Call 911.", utteranceId=talkback_6, TtsSpan=null, locale=null, event=type:EVENT_TYPE_ACCESSIBILITY subtype:TYPE_VIEW_FOCUSED displayId:0 time:410283
12-24 19:50:03.006 V/talkback: SpeechControllerImpl( 3028): Speaking fragment text="Possible emergency. This looks dangerous. Call 911.", utteranceId=talkback_7, TtsSpan=null, locale=en_US, event=type:EVENT_TYPE_ACCESSIBILITY subtype:TYPE_VIEW_ACCESSIBILITY_FOCUSED displayId:0 time:410450
12-24 19:50:03.010 D/talkback: FailoverTextToSpeech( 3028): Received utterance completed for "talkback_6", returned false
12-24 19:50:03.011 V/talkback: SpeechControllerImpl( 3028): Interrupted 6 with talkback_7
12-24 19:50:03.242 V/talkback: FeedbackFragmentsIterator( 3028): onFragmentRangeStarted ,  speak word = Possible
12-24 19:50:03.651 V/talkback: FeedbackFragmentsIterator( 3028): onFragmentRangeStarted ,  speak word = emergency
12-24 19:50:04.542 V/talkback: FeedbackFragmentsIterator( 3028): onFragmentRangeStarted ,  speak word = This
12-24 19:50:04.828 V/talkback: FeedbackFragmentsIterator( 3028): onFragmentRangeStarted ,  speak word = looks
12-24 19:50:05.078 V/talkback: FeedbackFragmentsIterator( 3028): onFragmentRangeStarted ,  speak word = dangerous
12-24 19:50:05.947 V/talkback: FeedbackFragmentsIterator( 3028): onFragmentRangeStarted ,  speak word = Call
12-24 19:50:06.184 V/talkback: FeedbackFragmentsIterator( 3028): onFragmentRangeStarted ,  speak word = 911
12-24 19:50:07.295 D/talkback: FailoverTextToSpeech( 3028): Received utterance completed for "talkback_7", returned true
12-24 19:50:07.296 V/talkback: SpeechControllerImpl( 3028): Speaking fragment text="Heading", utteranceId=talkback_7, TtsSpan=null, locale=null, event=type:EVENT_TYPE_ACCESSIBILITY subtype:TYPE_VIEW_ACCESSIBILITY_FOCUSED displayId:0 time:410450
12-24 19:50:07.351 V/talkback: FeedbackFragmentsIterator( 3028): onFragmentRangeStarted ,  speak word = Heading
12-24 19:50:07.998 D/talkback: FailoverTextToSpeech( 3028): Received utterance completed for "talkback_7", returned true
```

<img src="android-talkback-card.png" width="200" alt="The Result screen of the test copy on Android. In the red card, a green frame, TalkBack's focus, is around the title: This looks dangerous. Call 911. The Call 911 button is right below it.">

- **Not covered:** what TalkBack says when the phone's own late alert shows, any other screen, any other language, and a real Android phone.

## Not covered here
- The camera row and everything VoiceOver says: a real iPhone.
- The live map's write protection (#251). It was checked on the live map itself ([STATUS](../../../STATUS.md#live)).
- Nobody has tried Fixline on an iPhone in Low Power Mode. Preparing a photo may hang there ([STATUS](../../../STATUS.md#known-limitations)).
- The other 911 rows at `6ed966c`, and all of them at `4d2f086`. No file of the card or the alert changed between `5f025f9` and either of them.
- Los Angeles and San Diego (#294). Their pictures were taken in the same session as part 1 and aren't on this page.
