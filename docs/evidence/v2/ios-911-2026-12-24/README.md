# The 911 warnings and the map on the iPhone Simulator

Two sessions of the same day, for the iPhone rows of #332:
- **[Part 1](#part-1-the-911-warnings), the 911 card (#304, #305) and the late 911 alert (#317), at `5f025f9`:** every row passed on its first try. The camera row isn't here, because the Simulator can't show it.
- **[Part 2](#part-2-the-map-pins-and-the-demo-places), the map pins (#318) and the demo places (#333), at `4d2f086`:** every tap opened the right card, and the demo places read as they should. The session also found a fault, #335: with the key open, a place card covers the whole map. Whether a bubble shows over a tapped pin is still open.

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

**Still open: that no bubble shows over a tapped pin.** Every pin tapped here was behind its card in the next frame, so neither a picture nor the film can show it. The accessibility tree listed no bubble, and none was left after *Close*. A pin near the top of the map would stay in view.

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

## Not covered here
- The camera row and everything heard: a real iPhone.
- The live map's write protection (#251), and the Android row of #317.
- The 911 rows at `4d2f086`. No file of the card or the alert changed between `5f025f9` and `4d2f086`.
- Los Angeles and San Diego (#294). Their pictures were taken in the same session as part 1 and aren't on this page.
