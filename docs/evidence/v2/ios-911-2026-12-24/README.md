# The 911 warnings and the map on the iPhone Simulator

Four sessions of the same day, for #332. Everything ran on an iPhone Simulator, and part 4 also on an Android emulator:
- **[Part 1](#part-1-the-911-warnings), the 911 card (#304, #305) and the late 911 alert (#317), at `5f025f9`:** every row passed on its first try. The camera row isn't here, because the Simulator can't show it.
- **[Part 2](#part-2-the-map-pins-and-the-demo-places), the map pins (#318) and the demo places (#333), at `4d2f086`:** each pin that was tapped opened its own card, and a tap just above one opened nothing, which is right. The demo places read as they should. The session also found a fault, #335: with the key open, a place card covers the whole map.
- **[Part 3](#part-3-the-key-fold-and-the-bubble), the fix for #335 and the last question about #318, at `6ed966c`:** the key folds and the map stays in view. No bubble shows over a tapped pin.
- **[Part 4](#part-4-the-request-headers-and-the-911-rows-again), at `6ed966c`:** the app looked like no website to the server, on iOS and on Android (#322). Rows 1 and 4 of part 1 passed again on this version.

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

## Not covered here
- The camera row and everything heard: a real iPhone.
- The live map's write protection (#251), and the Android row of #317.
- The other 911 rows at `6ed966c`, and all of them at `4d2f086`. No file of the card or the alert changed between `5f025f9` and either of them.
- Los Angeles and San Diego (#294). Their pictures were taken in the same session as part 1 and aren't on this page.
