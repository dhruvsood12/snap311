# The late 911 alert, answered, before v2.0.3

Two looks that `docs/RELEASE.md` asked for before the tag, by a Claude agent, on January 2, 2027, 09:32 to 09:44 UTC. One round each. No real phone.

- **The app:** the code of `767daf4`, changed into a test copy that can't call, file or open anything. `lateWarning.ts` differed only in the call.
- **The phones:** iPhone 17 Pro Simulator (iOS 26.3.1, Expo Go 58.0.7) and an Android emulator (Android 16, 411 points wide, Expo Go 58.0.5). Normal text, upright, no keyboard, development bundles.
- **What was made up:** the photo, the place and the answers. A stand-in for the server held each report and let its emergency go on command. Sending the reports and leaving their pages was done in code.
- **What was touched:** *Close*, and on Android once *Retake*. No 911 button and no 911 link was touched. Before the first touch on each phone, the script had to refuse both.

![Four screens side by side. iPhone: the first alert, "Possible emergency". iPhone: the second alert, "Another possible emergency". Android: the second alert, back after an early Close. Android: the first alert, back after another message had taken its place. Each has the buttons Close and Call 911.](alerts.jpg)

## Two alerts, one after the other (#379)
| | iPhone (UTC) | Android (UTC) |
|---|---|---|
| The first alert, "Possible emergency" | 09:32:20.064 | 09:42:03.488 |
| The second warning lands, the first alert stays | 09:32:31 | 09:42:06 |
| *Close* on the first | 09:32:50.398 | 09:42:10.177 |
| The second alert, "Another possible emergency" | 2 ms later | in the same millisecond |
| An early *Close* on it | not tried | 09:42:10.608, 431 ms later. It didn't count, and the alert came back with the same words at 09:42:10.619 |
| A later *Close* on it | 09:33:08.914, no alert left | 09:42:21.809, no alert left |

**Why the early *Close* wasn't tried on the iPhone:** our rule for tests near a 911 button allows one touch at a time there, with a new look before the next. That takes longer than the 2.1 seconds.

## A warning that is still owed comes back, on Android (#360)
A finger rested on *Retake* when the warning came, and lifted after it.

| UTC | What |
|---|---|
| 09:43:42.699 | the late alert, "Possible emergency" |
| 09:43:44.025 | the finger has lifted, and the app asks for its own message, "Replace the photo" |
| 09:43:44.033 | the late alert is taken down without an answer |
| 09:43:44.034 | the app asks for the late alert again, with the same words |
| 09:44:09.491 | *Close*, no alert left |

"Replace the photo" was up too briefly for a picture. It's known from the app's own log. It's gone when the warning is back, so *Retake* has to be pressed again.
