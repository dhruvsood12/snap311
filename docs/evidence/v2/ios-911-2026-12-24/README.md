# The 911 warnings on the iPhone Simulator

**Result: every row below passed on its first try.** These are the iPhone rows of #332 for the 911 card (#304, #305) and the late 911 alert (#317), except the camera row, which the Simulator can't show.

| | |
|---|---|
| **App** | `5f025f9f63f50df777da6efb497778ee85682c60`, in Expo Go. Every file was compared with git first |
| **Device** | iPhone 17 Pro Simulator, iOS 26.3 |
| **When** | First row 2026-12-23T23:56:53Z, last row 2026-12-24T00:24:24Z |
| **Who** | A Claude agent, not a person |

## How to read this
- **The emergency answers were made up.** A small local server gave them in place of Claude. Claude was never called. Nothing was filed with a city or saved to the live map.
- **Some answers were held back and released by hand,** so that they arrived at the moment a row needs. Rows 6, 7 and 8 used a fixed delay instead: 10, 3 and 3 seconds.
- **The rest was real:** the image model ran on the Mac, and the check for open reports read San Francisco's public data. The server's code was older than the app's, at `45e3868`.
- **Neither *Call 911* nor *In danger? Call 911* was ever pressed.**
- **Clocks in the pictures:** the status bar was set to 9:41. The time in the title bar is the Mac's own, 5.5 hours ahead of UTC.

**What the Simulator can't show:** anything VoiceOver says, the alert over the camera, how a real iPhone pauses an app in the background, and what *Call 911* does.

## The card on the Result screen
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

## The late alert, after leaving the Result screen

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

## Noticed on the way, not about a warning
- **Swiping back with the category list open** closes the list and stays on Result, as it should (#305), but the Report screen slides in for about half a second first. The *Back* button doesn't do that.
- **Once Result is scrolled,** the photo lies over the *Back* button in the accessibility tree. VoiceOver may then say "Your photo" where the arrow is. That needs a real phone.

## Not covered here
- The camera row and everything heard: a real iPhone.
- The map pins (#318), the live map's write protection (#251), and the Android row of #317.
- Los Angeles and San Diego (#294). Their pictures were taken in the same session and aren't on this page.
