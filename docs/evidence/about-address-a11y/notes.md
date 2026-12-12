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

Seen on the way: the first 210 characters typed by the Simulator tool arrived as 132. A second 77-character batch filled the field to 200 as expected. This looks like the tool typing faster than the controlled field re-renders with its lookup. It wasn't reproduced at human speed and isn't attributed to this change.
