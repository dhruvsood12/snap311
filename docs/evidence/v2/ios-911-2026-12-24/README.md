# The 911 warnings and the map on the iPhone Simulator, an Android emulator and an iPhone

The sessions for #332. Parts 1 to 4 ran on an iPhone Simulator, parts 4 and 5 on an Android emulator, part 6 on Dhruv's iPhone, and parts 7 and 8 on the Simulator and the emulator:
- **[Part 1](#part-1-the-911-warnings), the 911 card (#304, #305) and the late 911 alert (#317), at `5f025f9`:** every row passed on its first try. The camera row isn't here, because the Simulator can't show it.
- **[Part 2](#part-2-the-map-pins-and-the-demo-places), the map pins (#318) and the demo places (#333), at `4d2f086`:** each pin that was tapped opened its own card, and a tap just above one opened nothing, which is right. The demo places read as they should. The session also found a fault, #335: with the key open, a place card covers the whole map.
- **[Part 3](#part-3-the-key-fold-and-the-bubble), the fix for #335 and the last question about #318, at `6ed966c`:** the key folds and the map stays in view. No bubble shows over a tapped pin.
- **[Part 4](#part-4-the-request-headers-and-the-911-rows-again), at `6ed966c`:** the app looked like no website to the server, on iOS and on Android (#322). Rows 1 and 4 of part 1 passed again on this version.
- **[Part 5](#part-5-the-late-alert-and-talkback-on-android), Android:** the late 911 alert came up twice the first time (#317). That is fixed, and with the fix it came once, also after Android had paused the app. TalkBack read the title of the Call 911 card (#305).
- **[Part 6](#part-6-voiceover-on-dhruvs-iphone), Dhruv's iPhone:** VoiceOver read the title of the Call 911 card (#305), as Dhruv reported on December 28, 2026. Their message also names "the iphone check" as passed, and doesn't say what that covered. A second message, on December 29, reports several reports and a VoiceOver check on two iPhones, all of which worked.
- **[Part 7](#part-7-the-late-alert-while-someone-is-typing), iPhone Simulator and Android emulator:** at the largest text size on the iPhone, the late alert's buttons came up where keys had been a moment before (#317). That is fixed: if the keyboard is open or the cursor is in a text field, a press in the first 2.1 seconds doesn't count, and the alert comes again. With one of the iPhone's three largest text sizes and the phone sideways, the alert can hide its *Close* button (#362). That isn't fixed.
- **[Part 8](#part-8-a-tap-while-another-finger-rests-on-the-screen), Android emulator and iPhone Simulator:** if one finger rests on the screen first, a second one's tap can be lost (#361). On the emulator, taps on *Change* were lost in 15 of 15 tries. The Simulator couldn't try that order. The cause is in React Native, and this isn't fixed.

**The version number:** the checks at `995df58` in part 5, all of part 7, and part 8 on the Simulator and the emulator ran with an app whose About says v2.0.1. All the others ran with versions that still say v2.0.0, the test copies of parts 5 and 6 among them. Nothing else in the app's code changed with the number. The fixes in [part 5](#part-5-the-late-alert-and-talkback-on-android) and [part 7](#part-7-the-late-alert-while-someone-is-typing) came after it. The design session (Claude) looked at About in the iPhone 17 Pro Simulator, in light mode, on December 24, 2026, between 12:25 and 12:34 UTC, at `b7bb576` with one change, the photo time limit of 180 seconds. The last paragraph of About ends with "v2.0.1" (`about-version.png`).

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
- **What this review missed:** later on December 24, the same agent found a rare way to lose a warning on the iPhone, if the app is very busy just as someone leaves it (#359). It was there before this fix too, it can also hit an alert that comes back after an early press ([part 7](#part-7-the-late-alert-while-someone-is-typing)), and it's in [STATUS](../../../STATUS.md#known-limitations).
- **What that model can't show:** a real phone's timing, a phone maker's own Android, a phone that closes the app, and screen readers. A warning can still be missed if Fixline isn't open when Claude answers, and two alerts can still come up in rarer cases ([STATUS](../../../STATUS.md#known-limitations)).
- **This fault is in no release.** v2.0 doesn't have the late alert (#325 brought it), and the fix was made before v2.0.1.

### With the fix: once
At `995df58`, but for the first line, which ran on a copy of `6ed966c` with the same fix. The other five ran in one app run, opened anew at 14:37Z, without opening the Map tab. Every row passed on its first try. After the next change to this alert, the rows were run again ([part 7](#part-7-the-late-alert-while-someone-is-typing)).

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

## Part 6: VoiceOver on Dhruv's iPhone

| | |
|---|---|
| **App** | The test copy of part 5, "Fixline TEST", made from `6ed966ca6638ea332402372b670cb6db8c5c772f`, in Expo Go. It can't call anyone, and its answers are made up. The two fixes of the late alert, in parts 5 and 7, weren't in it. They don't touch the card |
| **Device** | Dhruv's iPhone. Model and iOS version: not recorded |
| **When** | Not recorded. Dhruv reported it on 2026-12-28 |
| **Who** | Dhruv |

**The title of the Call 911 card (#305):** on December 28, 2026, Dhruv reported that this check passed: VoiceOver read it when the card came. Their message:

```text
I did the iphone check and voiceover check they both passed
```

The steps they had been given said what should be heard: "Possible emergency. This looks dangerous. Call 911." The words they heard aren't written down, so this page doesn't say whether the title was read whole, or more than once.

The message also names "the iphone check". It doesn't say what that covered, so nothing more is written about it here.

**Whether a photo from the iPhone's own camera got to Result** isn't recorded.

**A second message, on December 29, 2026:** Dhruv reported that they had tested several reports and run the app in Expo Go, that everything worked, and that their VoiceOver check had passed. All of it was on real iPhones, theirs and a second one.

- **Counted as:** the app and VoiceOver, used by hand on two iPhones, passed as a whole.
- **Not written down:** the app's version, the models and iOS versions, and the results of single steps. So a line elsewhere that asks for one certain thing on a real phone, such as the late alert over the camera, stays open until somebody names it. The steps are in [PHONE_RUN](../../../PHONE_RUN.md).

## Part 7: the late alert while someone is typing

| | |
|---|---|
| **App, without the fix** | `3d9567bb19bf7810cfc688b07fdcb366db99c09b`, in Expo Go, as a test copy that can't call anyone. Its emergency answers are made up |
| **App, with the fix** | `4ec34bfaef69201ed75f4083c811c9790223fb9c`, in Expo Go 58.0.7 on the iPhone and 58.0.5 on Android, as the same kind of test copy. The release has `b538ffbb23615012ab84039228bb0f58288ce105`. Both have exactly the same files, and only the commit message differs |
| **Devices** | iPhone 17 Pro Simulator, iOS 26.3, and an Android 16 emulator, both in light mode, apart from one picture in dark mode, and upright except where the page says sideways |
| **When, without the fix** | 2026-12-24, 22:18Z to 22:41Z, first the iPhone and then Android |
| **When, with the fix** | iPhone 2026-12-24, 23:33Z to 23:41Z, and 2026-12-25, 00:00Z to 00:18Z. Android 2026-12-25, 00:47Z to 01:40Z |
| **Who** | A Claude agent, not a person |

**A mistake in these checks: *Call 911* was pressed once.** Nobody is meant to press it, on any copy. On December 24, 2026, at 23:41:01 UTC, on the iPhone Simulator, a tap of the agent did, in the late alert.
- **No call went out, and none was possible.** Every line that opens a phone number had been taken out of this copy, so there the button only ends the warning. The code that the app was running was searched for such a line and had none. A Simulator can't make calls, and its log shows no attempt.
- **How it came about:** the test server held an emergency answer back, but let it go by itself after 40 seconds. The agent didn't look, and sent a chain of taps for the next row, at the largest text size. The first tap on a letter hit *Call 911*, which stands exactly there at that size.
- **What changed after it:** the server never lets such an answer go by itself. No key is tapped any more, and letters go in through the tool's text input. Before a tap, a script reads the screen. It refuses if it can't read it, or if *Call 911* or *In danger? Call 911* is at that point.
  - **On the iPhone,** the script checked the screen before each tap except *Back*, which came just over a second after a checked tap, and then the simulator tool made the tap. A refusal would have closed the app first, but none of these taps was refused. After an answer was let go, the tool tapped only *Close*, by its name and never by a point. Mostly, the script didn't read the screen again before that.
  - **On Android,** the script read the screen and made the tap itself, in one step. After an answer was let go, it tapped only a point inside *Close*. For a row of quick presses it read the screen once. Before each of them, 14 at most, it then only checked that the alert's window was there.
- **How this was checked:** before each session, the copy and the code that the phone loads are checked for anything that opens a phone number. The script was tried on saved screens and on copies broken on purpose. Before the iPhone's first tap under these rules, that was 77 checks. For Android the picture of the screen was taken in a new way, and all of it ran again, with 98. Both times, every check came out as it should. On the running phone, the script was then asked for the link *In danger? Call 911*, and refused.
- **It says nothing about the fix.** No field was in use when that warning came, so nothing was held back.

### The fault
**When the late alert comes while someone is typing, its buttons come up over what stood there a moment before.** At the largest text size on the iPhone, that was letters. A finger that is typing could close the warning before anyone has read it, or start a call to 911.

The last letter was typed at least 3 seconds before the answer came. The numbers are points from the top of the screen:

| Phone, text size and field | *Close* | *Call 911* | Keyboard from | Letters from | What stood there a moment before |
|---|---|---|---|---|---|
| iPhone, normal, address | 483 to 531, on the left | 483 to 531, on the right | 539 | 590 | The row with the match |
| iPhone, normal, *Note* | The same | The same | 539 | 590 | The row *Report in English* and the label *Note* |
| **iPhone, largest, address** | 672 to 797 | 539 to 664 | 539 | 590 | ***Call 911*:** the word suggestions, q to p, and the upper part of a to l. ***Close*:** the lower part of a to l, z to m, and most of the row with the space bar |
| Android, normal, address | 498 to 546, on the left | 498 to 546, on the right | 578 | 631 | The lower part of the row with the match, and the gap below it |
| Android, normal, *Note* | The same | The same | 578 | 631 | The card with the location, with its *Change* where *Call 911* came. That depends on where the page stands: it had been scrolled by hand, by about 32 points, to reach *Note* |
| Android, largest, address | 548 to 603, on the left | 548 to 603, on the right | 578 | 631 | The row with the match, and for the lower 25 points the word suggestions |

- **The keyboard:** on the iPhone it closed while the alert faded in, and came back by itself after *Close*. On Android it stayed open behind the alert, dimmed, and was still there after *Close*. The text was still there on both.
- **On Android,** no letter was under a button.
- **Text sizes in between, on the iPhone:** the buttons reach the letters from the second accessibility size on. That is approximate, because the size was changed while the alert was up. For the largest size, it was changed while the keyboard was open.
- **A tap just as the alert came up,** one try on each phone, at the place of *Close*: on the iPhone it did nothing. On Android it picked the match under the alert, and the alert stayed. One try doesn't show that such a tap is harmless.
- **One alert** came each time.
- ***Note* at the largest text size** wasn't tried without the fix.
- **On the iPhone, the alert's own text doesn't fit at the largest text size.** Its last word, "911.", shows only after scrolling inside the alert, with *Call 911* right below it. The fix doesn't change that.

<img src="typing-ios-keys-largest.png" width="200" alt="Without the fix: the Report screen on iPhone at the largest text size, while someone types an address. The keyboard covers the lower part of the screen.">
<img src="typing-ios-alert-largest.png" width="200" alt="Without the fix, a moment later: the alert Possible emergency. Its text ends with the word call. Below it are the button Call 911, where the word suggestions and the top row of letters were, and the button Close, where the lower rows of keys were.">
<img src="typing-android-keys-largest.png" width="200" alt="Without the fix: the Report screen on Android at the largest text size, while someone types an address. The link In danger? Call 911 is in sight, and the keyboard covers the lower part of the screen.">
<img src="typing-android-alert-largest.png" width="200" alt="Without the fix, a moment later: the alert Possible emergency over the dimmed screen, with the keyboard still open behind it. The buttons Close and Call 911 stand side by side at the upper edge of the keyboard.">

### The fix
`b538ffb`. The alert comes at once, as before. If someone was typing when the warning arrived, a press in the first 2.1 seconds doesn't count, and the alert comes again. That holds for *Close* as often as it's pressed early, and for *Call 911* only once. Once the alert is back, the next press on *Call 911* calls. After the 2.1 seconds, the first press on the alert counts. If nobody was typing, or the phone couldn't start the call, nothing is held back. "Typing" means here that the keyboard is open or the cursor is in a text field, even if nobody has typed for a while.
- **When the app looks:** once, when the warning arrives, and only if the app is open then. If the phone can't say, nothing is held back.
- **The 2.1 seconds** run once for each warning, from its arrival. An early press doesn't start them again, and neither does coming back to the app.
- **Why 2.1 seconds:** on the iPhone, the app hears of a press 0.5 to 0.6 seconds late. So 1.5 to 1.6 seconds are left at the finger. That was measured on the iPhone Simulator in Expo Go 58.0.7, and a real iPhone can differ. On the Android emulator, the press reached the app 0.06 to 0.21 seconds after the finger, so there it's about 2 seconds.
- **Someone who was typing may have to press again.** So may someone who only left the cursor in a text field and presses quickly.
- **What that costs:** On the iPhone, a real *Call 911* then comes about a second later than before, plus the time to press again. That's worked out from the measured delays, not measured.
- **Between two alerts, a quick second press can reach the page.** While you're changing the address, it can pick the suggested address or *Use my location instead*. The report then has another location than before. It's on the card, and *Change* undoes it.
  - **Seen once, on the Android emulator:** 1 of 10 quick presses, with the address field in use at the largest text size, 0.7 seconds after the new alert was asked for. It picked the suggested address, which lay under *Close*.
  - **Without the fix,** someone who presses twice that quickly hits the page too, because there the first *Close* really closes the alert.
  - **On the iPhone Simulator,** in the trial below, 3 of 141 quick taps reached the page, 0.11 to 0.13 seconds after the new alert was asked for. All three fell on the words *Report in English*, with *Note* in use at normal text size, and nothing happened. *Change* stands at the right end of that card.
  - **On *Call 911*:** Once the alert is back, the next press on *Call 911* always calls. On the iPhone that takes about a second. At the largest text size, with *Note* in use, *Identify* lies under *Call 911*, so a second press before that can open the result instead. The alert still comes, on top of the result. Once the result is there, coming back empties Report, so the photo and the note are gone. The place of *Identify* is read from a picture (`typing-ios-fixed-largest.png`, below), and nobody has seen a press land on it there. In points from the top, *Call 911* is at 538 to 663, *Identify* at about 617 to 675, and *Close* at 672 to 797. Under the lower half of *Close* lies the tab bar, with *Map* almost in its middle, so a quick second press there could open Map. Nothing gets lost by that, because Report empties itself only when that photo's result is there. Nobody has seen it. The trial's taps lay below *Identify*.
  - **While someone types in *Note* on Android,** the card with the location lies there, beside its *Change*, or the edge of the note field.
  - **No 911 button or link** lies under *Close*, on either phone.
  - **How long the page is open:** on the iPhone Simulator, there was no alert on the screen for 0.27 to 0.28 seconds with no field in use, and for 0.32 to 0.38 with one. For most of that time, taps didn't reach the page. On the Android emulator, the new alert was drawn 0.1 to 0.75 seconds after the early press. The emulator is slow, so a phone will probably be quicker, but that wasn't measured.
- **On Android,** coming back to the app asks for a new alert. If an early press on the old one lands in that same instant, it asks for no third.
- **On a busy phone** an early *Close* can still count as a late one, because the app only sees when a press reaches it. *Call 911* is never held back by that.
- **On the iPhone, Return on a hardware keyboard** presses the preferred button, and that is *Call 911*. Someone who ends an address with Return, twice, can still call 911: the first press is held back, but once the alert is back, the next one isn't. That comes from Apple's documentation and the code, and nobody has tried it.
- **Tests:** 45 of the 128 tests for this alert fail on the code before the fix, and all 128 pass with it. The reviewer ran them. The 64 that were there before are unchanged.
- **How an early *Call 911* is held was not tried on a device**; that rule is held by tests alone.
- **It is in no release.** v2.0 doesn't have the late alert (#325 brought it), and the fix was made before v2.0.1.

Closing the keyboard and waiting a second before the alert was tried first, and dropped ([DECISIONS](../../../DECISIONS.md#2026-12-24)).

**The review.** A second Claude agent, who hadn't written the fix, reviewed `4ec34bf`: first the code, then a model of both phones built from React Native's source that ran the app's real code, then the tests with 37 faults of its own. In the model, no order of presses, leaving and returning lost a warning, and the first press on the alert after 2.1 seconds always counted. If nobody was typing, the alert behaved exactly as before. Two alerts can still come up on Android in the rare cases known before. The rare way to lose a warning on the iPhone (#359) is still there: this fix neither causes nor cures it. The review shows nothing about a real phone, a built app or a screen reader.

### Before the fix was built: a trial
On December 24, 2026, from 23:06 to 23:18 UTC, in a throwaway copy of `3d9567b`, the alert was asked for again straight from *Close*. That was on the iPhone 17 Pro Simulator, in Expo Go 58.0.7. **50 of 50 second alerts came.**
- **Its limits:** the last letter was typed about 3 seconds before the answer. The address field wasn't tried at normal text size, and Android wasn't tried at all.
- **This isn't a check of the release.** The rows below are.

### With the fix
**What these rows show:** in Expo Go, on one iPhone Simulator and one Android emulator, what the alert did in these cases. No built app and no real phone was tried.

**How the letters were typed:** in the rows from before 23:41 UTC on December 24, by a finger on the on-screen keyboard. In all later rows, through the tool's text input. On the iPhone, that closes the keyboard and leaves the cursor in the field.

**iPhone Simulator, with the cursor in a field.** Times to a press count from the moment the app got the warning, from its own log:

| Row | Letters and keyboard | Early *Close* | Then | Next *Close* | Then | Warning at (UTC) |
|---|---|---|---|---|---|---|
| Address field, normal text size | On-screen keyboard | 1.32 s | The alert came back | 3.50 s | Gone, nothing for 20 s | Dec 24, 23:35:07 |
| *Note*, normal text size | On-screen keyboard | 1.32 s | The alert came back | 3.45 s | Gone, nothing for 20 s | Dec 24, 23:36:26 |
| *Note*, largest text size (`typing-ios-fixed-largest.png`) | On-screen keyboard | 1.31 s | The alert came back | 4.79 s | Gone, nothing for 20 s | Dec 24, 23:37:44 |
| Address field, largest text size | On-screen keyboard | 1.29 s | The alert came back | 3.31 s | Gone, nothing for 20 s | Dec 24, 23:39:03 |
| *Note*, normal text size, a fifth time | Text input, the keyboard just closing | 1.62 s | The alert came back | 3.98 s | Gone, nothing for 20 s | Dec 25, 00:03:18 |
| *Note*, normal text size, and out of the app at once | Text input, keyboard open | 1.24 s, just after the app had lost the foreground | Nothing while away. The alert was there on return | 15.74 s | Gone, nothing for 20 s | Dec 25, 00:14:04 |
| Quick presses, *Note*, normal text size | Text input, keyboard open | 1.19 s | The alert came back | 2.36 s | Gone, nothing for 20 s | Dec 25, 00:15:53 |
| Quick presses, *Note*, largest text size | Text input, keyboard open | 1.12 s | The alert came back | 2.20 s | Gone, nothing for 20 s | Dec 25, 00:17:23 |

- **A first try with quick presses** has no result for the closing (Dec 25, 00:04:50). An early press reached the app after 1.11 seconds, and the alert came back. The other presses were over before the 2.1 seconds, so the alert was still up 20 seconds later, as it should be.
- **With that try, these were 9 warnings, and the alert came back every time.**
- **The last letter** came 0.10 to 0.15 seconds before the warning in the first five rows, and 1.3 to 1.4 seconds before it in the others.
- **Quick presses:** ten at normal text size and seven at the largest, 0.1 seconds apart. The first that reached the app after 2.1 seconds closed the alert. The ones in between did nothing. The rows don't show what a tap does in the gap between two alerts. For that, see the trial above.

**iPhone Simulator, no keyboard and no cursor:**

| Row | What was seen | *Close* | Then | Warning at (UTC) |
|---|---|---|---|---|
| After *Back*. No field had been touched since the app was opened | The alert, at once | 1.19 s | Closed at once, although it was early. Nothing for 20 s | Dec 24, 23:33:47 |
| The warning came while the app was in the background | Nothing while away, and the alert on coming back | 24.08 s | Gone, nothing for 20 s | Dec 25, 00:11:08 |
| Over the open photo picker | The alert, at once, over the picker | 4.14 s | Gone, nothing for 20 s. The picker was still open | Dec 25, 00:12:28 |

**In these 3 warnings, the first *Close* counted.**

**Android emulator, with the cursor in a field.** All of these ran on December 25. The letters came through the tool's text input, and the keyboard was open, except where it says otherwise:

| Row | Early *Close* | Then | Next *Close* | Then | Warning at (UTC) |
|---|---|---|---|---|---|
| *Note*, normal text size | 1.28 s | The alert came back | 5.74 s | Gone, nothing for 15 s | 01:03:43 |
| Address field, normal text size | 1.39 s | The alert came back | 5.99 s | Gone, nothing for 15 s | 01:04:58 |
| *Note*, largest text size | 1.23 s | The alert came back | 5.61 s | Gone, nothing for 15 s | 01:10:51 |
| Address field, largest text size | 1.32 s | The alert came back | 5.69 s | Gone, nothing for 15 s | 01:12:06 |
| *Note*, largest text size, with all the screen's pixels (`typing-android-fixed-largest.png`) | 1.72 s | The alert came back | 7.87 s | Gone, nothing for 15 s | 01:39:24 |
| The cursor left in *Note*, the keyboard closed with *Back* 9.2 s before | 1.46 s | The alert came back, and the keyboard stayed closed | 6.68 s | Gone, nothing for 15 s | 01:22:25 |
| *Note*, and out of the app at once | 1.54 s | The app had asked for the alert again before it was in the background. One alert on return | 16.55 s | Gone, nothing for 15 s | 01:24:03 |
| Quick presses, address field, largest text size | 1.45 s | The alert came back. One press reached the page and changed the location ("The fix", above) | 2.69 s | Gone, nothing for 15 s | 01:16:53 |
| Quick presses, *Note*, normal text size | 1.45 s | The alert came back | 2.63 s | Gone, nothing for 15 s | 01:19:54 |

- **In these 9 warnings, the alert came back every time.**
- **A first *Close* after the 2.1 seconds** closed the alert at once. Four tries at the first row came too late and show that: after 2.50, 2.54, 2.43 and 3.56 seconds.
- **The last letter** came 0.07 to 0.14 seconds before the warning, and 10.7 in the row with the keyboard closed.
- **Quick presses:** five in each row, 0.16 to 0.5 seconds apart. The first that reached the app after 2.1 seconds closed the alert.

**Android emulator, the alert up, out of the app and back within two seconds,** with the cursor in *Note*:

| Try | Away for | On return | *Close* after the return | Then | Warning at (UTC) |
|---|---|---|---|---|---|
| 1 | 1.43 s | One alert | 8.0 s | Gone, nothing for 15 s | 01:25:24 |
| 2 | 1.82 s | One alert | 2.5 s | Gone, nothing for 15 s | 01:26:45 |
| 3 | 1.00 s | One alert | 3.4 s | Gone, nothing for 15 s | 01:27:59 |

In these three tries, *Close* came 4.9 to 9.9 seconds after the warning. An early *Close* right after coming back wasn't tried on a device. A test, faults put in on purpose and the models hold it.

**Android emulator, no keyboard and no cursor:**

| Row | What was seen | *Close* | Then | Warning at (UTC) |
|---|---|---|---|---|
| After *Back* | The alert, at once | 1.58 s | Closed at once, although it was early. Nothing for 17 s | 00:56:33 |
| A1, the first warning after the app was opened | One alert, and still one 15 s later | 21.71 s | Gone, nothing for 12 s | 01:31:36 |
| A2 | Android's own back button didn't close it | 7.97 s | Gone. Nothing after going out of the app and back in | 01:34:12 |
| A3 | The answer came 0.28 s after Android paused the app, and 0.98 s before it stopped it. Nothing while away, and one alert on return | 11.74 s | Gone, nothing for 12 s | 01:35:32 |
| A4 | The answer came 5.03 s after the pause. Nothing while away, and one alert on return | 10.77 s | Gone, nothing for 12 s | 01:36:42 |
| A5, out of the app and back in with the alert up | One before, one after, and still one 15 s later | 30.59 s | Gone, nothing for 12 s | 01:32:52 |

An earlier run of the first of these rows, at 00:50:30, had its *Close* after 8.19 seconds. It closed the alert.

**How the emulator ran:** a cold start, and half the pixels at half the density in all rows but one, so that reading the screen takes less than a second. The layout in points is the same.

<img src="typing-ios-fixed-largest.png" width="200" alt="With the fix: the alert Possible emergency on iPhone at the largest text size, after it came back. Its text ends with the word call. Below it are the buttons Call 911 and Close.">
<img src="typing-android-fixed-largest.png" width="200" alt="With the fix: the alert Possible emergency on Android at the largest text size, after it came back, over the dimmed screen with the keyboard still open. The buttons Close and Call 911 stand side by side at its lower edge.">

- **The cursor left in a field for a while, no keyboard, on the iPhone:** not tried. In the fifth row the keyboard was just closing and the cursor was in the field, and the alert came back.
- **How many alerts:** on the iPhone, the app's own log counts each one it asked for: 2 in each row with the cursor in a field, and 1 in each of the others. In its whole session, Android's log has 23 warnings and 37 alerts: 9 came back after an early press, and 5 took the place of an older one on return to the app. All 23 warnings ended with a press on *Close*. The alert's windows were counted after every step. In these rows there were never two at once, and none stayed away.
- **Expo Go and a built app:** the second alert is asked for straight from the button of the first. On the iPhone, it then depends on the window in front whether it gets a place on the screen. Expo Go 58.0.7 uses scenes, as a built app does (read from its own settings file). That's no proof for a built app, and none was tried.

### The phone sideways, with large text (#362)
On December 25, a Claude agent looked at the same alert with the phone sideways, on the files of `4ec34bf`: on the iPhone Simulator from 04:41 to 05:00 UTC, and on the Android emulator from 04:31 to 04:39 UTC. **With one of the iPhone's three largest text sizes, *Close* can be out of sight.** That isn't fixed. Each row is a new alert, with no field in use:

| Text size, iPhone | How the alert came | *Close*, sideways | *Close*, once the phone was upright |
|---|---|---|---|
| Largest | Upright, then the phone was turned | **Not there** | In full |
| Largest | Sideways | Only its upper edge, without the word | A strip, with the upper half of the word |
| Second largest | Upright, then the phone was turned | **Not there** | In full |
| Second largest | Sideways | Its upper edge, with the tips of the word | The word is cut a little at the bottom |
| Third largest | Upright, then the phone was turned | Only its upper edge, without the word | In full (read by the script, no picture) |
| Third largest | Sideways | The word is cut a little at the bottom | The word in full, the button's lower edge cut |
| Fourth largest | Upright, then the phone was turned | In full | In full (read by the script, no picture) |
| Fourth largest | Sideways | In full | In full |

- **Nothing hints at a second button** at the two largest sizes, if the phone was turned while the alert was up. There's no scroll bar.
- **An alert that came sideways keeps its low height** when the phone is turned upright. Turning it twice more didn't bring *Close* back in full, at any of the three largest sizes. At the largest, the strip is 51 points high, and it's 8 points below *Call 911*.
- **What helps:** once the phone was upright, at least a strip of *Close* was there every time, right under *Call 911*. Closing the app was tried once, between 05:05 and 05:08 UTC, at the largest size, with an alert that came sideways. After the app was opened again, no alert came back within about 33 seconds.
- **One tap on *Close* says nothing about the strip.** In the same session, *Close* was tapped once, by its name. The tap landed about 11 points below the alert, beside the strip, and the alert stayed. So whether a tap on the strip closes the alert isn't known yet.
- **At the fourth largest size,** *Close* stands beside *Call 911*. If the phone was turned while the alert was up, the last line of the alert's text is out of sight.
- **Smaller sizes:** at the fifth and sixth largest, everything was in sight both ways, and at normal size for an alert that came sideways. For these, the text size was only changed while an alert was up.
- **On the Android emulator,** the title, the text and both buttons were in sight in full at the largest text size (200%), both ways.
- **Not tried in these rows:** scrolling inside the alert, a tap on the strip (the one tap landed beside it), a real iPhone, and turning the phone to the other side. In dark mode there's only one picture, of the strip. It's a little lighter there than the alert around it. Dark mode was switched on while the alert was up.

**Not covered in this part:** a built app, a hardware keyboard, what VoiceOver and TalkBack say when this alert shows, how an early *Call 911* is held, dark mode apart from that one picture, and a real phone.

## Part 8: a tap while another finger rests on the screen

| | |
|---|---|
| **App** | A test copy made from `4ec34bfaef69201ed75f4083c811c9790223fb9c`, as in part 7, in Expo Go 58.0.7 on the iPhone and 58.0.5 on Android. It can't call anyone, and it has extra lines for the log. React Native 0.88.1, the same version as in v2.0 |
| **Device** | An Android 16 emulator, with half the pixels at half the density, and an iPhone 17 Pro Simulator, iOS 26.3 |
| **When** | 2026-12-25. Android 03:20Z to 03:28Z, iPhone 03:15Z to 03:18Z |
| **Who** | A Claude agent, not a person |

**If one finger rests on the screen first, a second finger's tap can be lost** (#361). On the Android emulator that happened in 15 of 15 tries, with 16 taps, all of them on *Change* beside the location. Nothing happened when the fingers lifted, either. The cause is in React Native (below). This isn't fixed. What helps: lift all your fingers and tap again.

**Nobody should try this on a 911 button,** on any copy. That it holds for *In danger? Call 911* and for *Call 911* on the red card follows from the code, and nobody tried it. The link is made with the same `TextLink` as *Change*, and the red card's button uses React Native's `Pressable`, as `TextLink` does.

**Android emulator,** on Report, with a photo and a location, and no field in use:

| What the fingers did | Tries | *Change* |
|---|---|---|
| One finger alone, to compare | 1 | Opened at once |
| One rests on the photo, the second taps, and the resting one lifts 1.5 s later | 3 | **Lost** |
| The same, but the resting finger lifts first | 2 | **Lost** |
| One rests on the empty margin beside the card | 2 | **Lost** |
| One rests beside the tab bar. The page's log shows neither finger | 2 | **Lost** |
| The resting finger moves 5 points | 2 | **Lost** |
| The resting finger moves 15 points, and the page starts to scroll | 2 | **Lost** |
| The second finger taps twice while the first one rests | 1 | **Lost,** both taps |
| Both fingers lift after a lost tap, then one taps again | 1 | The first tap was **lost,** and the new one opened it at once |
| *Change* is touched first, and only then does a finger come down on the photo | 3 | Opened, but only when the last finger lifted |

**iPhone Simulator:** its tool puts both fingers down together, so the order in which Android loses the tap couldn't be tried.

| What the fingers did | Tries | *Change* |
|---|---|---|
| One finger alone, to compare | 1 | Opened at once |
| Both down together, one on the photo and one on *Change*, and both up together | 2 | Opened at once |
| The same, but the finger on the photo moves 11 points | 3 | **Lost** in 2 of 3 |

**On a real iPhone,** nobody has tried it.

### Why the tap is lost
A Claude agent read the source of React Native 0.88.1 and built a test rig. The rig runs React Native's own touch code, and the phone's part of it is rebuilt by hand from the source.
- **On Android,** React Native looks up the element under the first finger only, and sends every later finger to that same element (`JSTouchDispatcher.kt`). So the button is never told of the tap, and nothing can come later either. If *Change* is touched first, it's told of everything, but its press counts only when no finger is left. The rig gave the same results as the emulator in every try that was rebuilt in it. The one with 15 points wasn't.
- **On an iPhone,** by React Native's source, not tried in that order: each finger gets its own element, so the button is told. But the press counts only when the last finger lifts (`noResponderTouches` in `ReactNativeResponder.js`). It's lost if the resting finger moves a little, because React Native then may look at that finger instead of the one on the button (`Pressability.js`). The rig gives the same, and it fits what the Simulator showed.
- **It isn't the app's page,** with one exception, on the iPhone: while a text field is in use, the page's `ScrollView` can take the resting finger, and then the tap is lost too. That was seen in the rig only.
- **Not affected by this cause:** the map's pins, because the map gets the fingers itself, and the late 911 alert, which is the phone's own window.
- **It isn't new in v2.0.1.** v2.0 has the same version of React Native.

### What this doesn't show
- **It was one emulator,** and the touches were sent through its console. It counts as a touch screen and a pen at once, so after *Change* Android showed its small pen toolbar instead of the keyboard. The app saw ordinary touches.
- **Not tried:** any 911 button, on purpose; the late 911 alert's buttons and the map's pins, with two fingers; the app's other buttons; a real phone; a screen reader.

## Not covered here
- The camera row, which needs a real iPhone, and what VoiceOver says beyond the title of the Call 911 card.
- The live map's write protection (#251). It was checked on the live map itself ([STATUS](../../../STATUS.md#live)).
- Nobody has tried Fixline on an iPhone in Low Power Mode. Preparing a photo may hang there ([STATUS](../../../STATUS.md#known-limitations)).
- The other 911 rows at `6ed966c`, and all of them at `4d2f086`. No file of the card or the alert changed between `5f025f9` and either of them.
- Los Angeles and San Diego (#294). Their pictures were taken in the same session as part 1 and aren't on this page.
