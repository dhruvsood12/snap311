# About and address field, Simulator evidence (PR #146)

Setup:
- Device: iPhone 17 Pro Simulator, iOS, light, default text size.
- App: Expo Go on a local Metro (port 8090) built from this branch at af6974e, in mock mode (no API base URL, no Convex).
- No API calls and no map writes. The address lookup is the phone's own geocoder.
- Date: Dec 12, 2026.

The accessibility tree lines below are copied from the Simulator's tree at the time of each screenshot.

## About: one stop per row (ios-about-steps.jpg, ios-about-accuracy.jpg)

Each numbered row is one element that reads its number as a number. Before this change, the tree had "01" and the sentence as two separate elements.

```
GenericElement "1. Reads your photo and names the problem, one of 17 categories, with a confidence score. When it isn't sure, it says so and shows its best guesses."
GenericElement "2. Names the agency that usually handles that kind of problem, from San Francisco's own 311 history."
GenericElement "3. Checks for open city reports of the same kind within 75 m, and how long similar problems usually take to fix."
GenericElement "4. Claude writes the report in your language, with an English copy for the city, and flags anything dangerous."
GenericElement "5. Adds it to the live map if you choose. Pins are colored by agency, 4 groups."
```

The dashed rows are one element each, with no dash read out:

```
GenericElement "It never files for you. Copy the report into sf311.org or the SF311 app."
GenericElement "It is not a City service. Agencies decide what gets fixed and when."
```

The headline and each accuracy figure are one element, figure first:

```
GenericElement "78.0%: Its top guess matches the category the 311 report was filed under. 95% interval 76.3% to 79.3%"
GenericElement "91.8%: The filed category is among its top 3 guesses."
GenericElement "75.1%: Top guess, weighted to the mix of problems San Francisco residents actually report."
GenericElement "68.6%: Photos it answers on its own. For the rest it shows its best guesses and you choose."
GenericElement "89.5%: Matches the filed category when it answers on its own."
```

The figures are the app's existing copy of reports/final_eval.json. This PR doesn't change them.

## Address field at 200 characters (ios-address-200.jpg)

The screenshot is cropped to leave out the chosen photo.

Typing past 200 characters stops at 200. The limit line shows directly under the field, before the lookup result, in both layout and swipe order:

```
TextField (TextEntry,IsEditing) "Street address" ="Market Street near Van Ness Avenue … Market Street Near Van Ne"
StaticText "Address is at the 200 character limit."
Button "Market Street near Van Ness Avenue … Market Street Near Van Ne, not found in SF, send as text"
```

Not shown here:
- The field's accessibilityHint ("Up to 200 characters."): the Simulator's tree doesn't list hints. a11y.test.mjs pins it.
- The spoken announcements: the Simulator can't capture speech. The exact strings are pinned in announce.test.mjs.

## Fast typing loses characters, on main too (A/B)

During the first pass, a 210-character burst from the Simulator tool landed as 132 characters. To find out whether this branch causes that, I typed the same burst 3 times on each side, clearing the field between runs:
- one Metro at a time, both in mock mode;
- main's code ran from a detached worktree at 5cb644c, whose AddressEntry has no onKeyPress.

| Side | 1-minute load | Characters that landed (of 210, cap 200) |
| --- | --- | --- |
| This branch, 31cfacf | 7 to 11 | 133, 141, 200 |
| main, 5cb644c | 5.6 to 6.2 | 159, 200, 140 |

Both sides drop characters, by similar amounts. So this is pre-existing and not caused by this change. The likely cause is the tool typing faster than the controlled field and its lookup re-render can keep up. Typing at human speed was not checked.

## Android emulator, at c6b5466 (after merging main with #147)

Setup:
- Device: fixline_pixel, Android 16, Gboard, Expo Go, mock mode.
- Location: Expo Go's location prompt was answered "Don't allow", so the address field shows. The answer was reset afterwards.
- TalkBack: on for the address runs only. Its log output level was set to VERBOSE for them and set back to ERROR after. TalkBack was then turned off, the log buffer cleared, and the emulator shut down.

### About (android-about-content-desc.txt, android-about-accuracy.jpg)

uiautomator lists each row as one focusable ViewGroup whose content-desc reads the number as a number ("1. Reads your photo…"). The "01" and the sentence underneath are separate TextViews that aren't focusable. The headline ("78.0%: Its top guess… 95% interval 76.3% to 79.3%") and each figure are one focusable element too, figure first.

### Address at 200 under TalkBack (talkback-address-200.txt, android-address-200.jpg)

The screenshot is cropped to leave out the photo. It shows the field at 200 with "Address is at the 200 character limit." directly under it, above the lookup result.

The keys were typed with `adb shell input tap` on Gboard's keys. These taps type a key without TalkBack's touch-exploration echo of the key name. So these runs show the timing and what TalkBack speaks, but not the key-echo flush. #147's talkback-final.txt measured that flush on the note, which uses the same mechanism.

- **A3, a refused burst** (z, then c about 1 s later): one "full" line, requested 1.54 s after the c marker and spoken to the end (`completed true`).
- **B, a refused key then Backspace 0.5 s later:** the field went to 199, the limit line disappeared, and no "full" line followed.
- **D, reaching 200 then a refused key 0.3 s later:**
  - "Address is at the 200 character limit." was spoken to the end.
  - TalkBack added its own "capital B. Maximum length reached".
  - The "full" line was requested on time, 1.54 s after the refused n, but it was never spoken. Gboard had a composing word, so the refused n produced "B replaced B. Maximum length reached", and then TalkBack re-read the whole field.
  - So the user hears the limit line and TalkBack's "Maximum length reached" twice, but not the "full" line.
  - This isn't a regression. main before this PR had no refusal line for the address at all. This branch's earlier shared-pause version would also have muted it, judging from the code (the limit line started a 3 s pause).
  - The note uses the same mechanism. Whether it loses the line the same way with a Gboard composing word wasn't checked here.

### Seen, not fixed

After reaching 200, a refused key within a moment (run D) gets its "full" line requested on time but not spoken. With a Gboard composing word, the refused key produces TalkBack's "B replaced B. Maximum length reached", and TalkBack then re-reads the field. The user still hears "Address is at the 200 character limit." and TalkBack's own "Maximum length reached", so the limit is conveyed. It isn't a regression. A fix would mean working around Gboard's composing re-read, which can't be verified well on the emulator.

The Report note uses the same mechanism but wasn't tested this way. These runs typed with `adb shell input tap`, which doesn't produce TalkBack's key-name echo, so the echo flush itself isn't reproduced here.

Seen on the way:
- Fast `adb shell input text` also loses characters on Android (55 of 200 landed in one burst), as it did on iOS on both main and this branch. The field was filled in short chunks instead.
- Held injected presses (350 ms) opened Gboard's alternatives popup instead of TalkBack exploring the key. That run is at the end of the log, marked as an artifact.
