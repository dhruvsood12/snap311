# Combined TalkBack pass, 2026-12-04

- **Build:** main 5fc4a05 (after #60, #62, #65, #66 and #67), served by Metro on 8084 in Expo Go.
- **Device:** fixline_pixel, emulator-5554, Android API 36, TalkBack 16.0.0.738667889.
- **How speech was captured:** TalkBack's log level was set to VERBOSE, and every spoken line was read from logcat ("Pipeline … action=SPEAK text=…"). These are the exact strings TalkBack sent to text-to-speech; no audio was recorded.
- **Gestures:** navigation used real TalkBack gestures (swipe right for the next item, double-tap to activate, touch to explore), sent as touchscreen hardware events through the emulator console. Injected `input` events skip TalkBack, so those were used only to drive the app directly: picking a photo, Identify, and switching tabs.
- **Afterwards:** TalkBack was turned off, and "Display speech output" and the VERBOSE log level were reverted. The "Accessibility Suite notifications" prompt was answered "Don't allow".

## Results by PR

| PR | What was checked | Heard | Result |
|---|---|---|---|
| #60 announcements | photo added | "Photo added." | pass |
| #60 | location found | "Location found." | pass |
| #60 | classification result | "Damaged sidewalk, 87 percent confident. Routed to SF Public Works." | pass |
| #60 | emergency card, add to map, failed +1, address matches | not exercised (see below) | not tested |
| #62 headings | Report, Result, picker, Map, About | "Photograph a street problem, Heading", "NOTE · OPTIONAL, Heading", "Damaged sidewalk, Heading", "WHY THIS ROUTE · 5 SIGNALS, Heading", "What is this?, Heading", "San Francisco, Heading", About section headings | pass |
| #66 roles and labels | Identify disabled | "Identify, Button, Take or choose a photo first., disabled" | pass |
| #66 | photo | "Your photo, Image" (Report and Result) | pass |
| #66 | Retake, Change links | "Retake, Button", "Change the location, Link", "Change the report language, Link", "Change category, Link" | pass |
| #66 | language chips | "checked, English, Radio button", "not checked, Español, Radio button" | pass |
| #66 | ConfidenceBar | "87, Confidence 0.87, floor 0.78, 87 percent confident, Progress Bar" | pass (TalkBack does treat it as a progress bar) |
| #66 | category options | "checked, Damaged sidewalk, Image model, 0.87, Radio button" | pass |
| #66 | +1 and Report it too | "+1 this report. Plus one: I see the same issue here, Button", "Report it too, Button" | pass |
| #66 | tabs | "selected, REPORT, Tab" | pass |
| #67 map markers | pin names | all 5 pins: "Unlabelled, Double-tap to activate" | **FAIL: blocker** |
| #67 | card focus on pin select | double-tapping a pin opened the card and focus moved to "SF Public Works" (the card title) | pass |
| #67 | focus return on close | "Close, Button", then double-tap gives "San Francisco, Heading" | pass |

## Findings

1. **Blocker (WCAG 4.1.2 and 1.1.1, Android):** TalkBack reaches every map pin, but each is "Unlabelled". On Android, react-native-maps stores `accessibilityLabel` only in a view tag, and Google Maps names a marker only from its `title`. A title also opens a native info window on tap. Expo Go can't take a native patch. The fix is a list alternative to the map, which also gives +1 a non-map path.
2. **Moderate (1.3.1 and 3.3.2):** the note field's only name is its placeholder ("e.g. Deep pothole in the right lane…, Edit box"). Give it a label such as "Note, optional".
3. **Low:** the legend reads "SFPUC, 1 reports", which is the wrong plural.
4. **Low:** "Something else, See all 17 categories, , Button" has an empty segment in the label.
5. **Low:** the progress bar starts with a bare "87,", because TalkBack reads the value before the label. Harmless.
6. **Low, verbosity:** the About step numbers ("01" to "05") and the accuracy figures are separate stops from their text, and "FIXLINE" and "SF" are two stops.
7. **Not the app:** "Tools, Image" is Expo Go's developer overlay.

## Not exercised
- The emergency (911) card announcement needs an emergency-category photo.
- The add-to-map and failed +1 announcements would write to the shared live map, which is off limits.
- The address-matches announcement is iOS only; Android uses a polite live region, and the typed-address flow wasn't run.
- The abstain announcement: the photo classified with confidence.
- VoiceOver: not available on the iOS Simulator.

## Evidence
Screenshots are in this folder:
- `ev-location-found.jpg` (TalkBack's on-screen caption "Location found.");
- `ev-map.jpg`;
- `ev-card-focus.jpg` (focus box on the card title);
- `ev-close-focus.jpg` (focus box on "San Francisco").

## Full spoken order
## Report screen, swipe-right order
- Photograph a street problem, Heading (explore by touch)
- The location comes from the photo itself or your phone.
- Take photo, Button / Double-tap to activate
- Choose photo, Button / Double-tap to activate
- Identify, Button, Take or choose a photo first., disabled|
- Take or choose a photo first.|
- selected, REPORT, Tab|
- Double-tap to activate|MAP, Tab|Double-tap to activate|
- ABOUT, Tab|Double-tap to activate|
- Tools, Image|
- 
- FIXLINE|
- SF|

## Report screen, photo picked (sidewalk photo from the library)
- Announcement after picking: Photo added.
- Location Accuracy dialog (Google), chose No thanks
- Announcement: Location found.

### Swipe-right order with a photo
- NEW REPORT · 1 / 2|
- Your photo, Image|
- Retake, Button|Double-tap to activate|
- GPS · 37.7749, −122.4194|
- Market St & Van Ness Ave (±5 m) · your location|
- Change the location, Link|Double-tap to activate|
- Report in English|
- Change the report language, Link|
- Double-tap to activate|NOTE · OPTIONAL, Heading|
- 0 / 500|
- e.g. Deep pothole in the right lane, cars swerving into the bike lane., Edit box|
- Identify, Button|Double-tap to activate|
- Photo and location ready|
- selected, REPORT, Tab|

### Language chips (explore by touch, after tapping Change)
- checked, English, Radio button|
- not checked, Español, Radio button|
- not checked, 中文, Radio button|
- not checked, Filipino, Radio button|
- Language chips: Done not tapped; Identify tapped

## Result screen
- Announcement after Identify: Damaged sidewalk, 87 percent confident. Routed to SF Public Works.
- First focus: NEW REPORT · 2 / 2

### Swipe-right order
- 4 Dec · 04:38|
- Your photo, Image|
- Damaged sidewalk, Heading|
- 0.87 conf.|
- 87, Confidence 0.87, floor 0.78, 87 percent confident, Progress Bar|
- ROUTED TO|
- DPW|
- SF Public Works|
- In San Francisco's own 311 history, this category usually goes to Street Use and Mapping.|
- 0 open reports within 75 m. None open of this kind in the last 30 days|
- Similar issues are typically fixed in about 4 days, most within 9 days. District 6, last 12 months|
- WHY THIS ROUTE · 5 SIGNALS, Heading|
- Change category, Link|Double-tap to activate|
- Double-tap to activate|Category: Damaged sidewalk, image model|
- Confidence: 0.87, ≥ 0.78 floor|
- Cross-check: Pending, Claude checks it when writing|
- Override: None, you kept the model pick|
- Location: Phone GPS, ±5 m|
- Write my report, Button|Double-tap to activate|
- Double-tap to activate|Claude writes it in English, with an English copy for the city.|
- Copy details for the city, Button|
- Open sf311.org, Button|
- Tools, Image|
- 

### Category picker (after tapping Change category), explore by touch
- What is this?, Heading|
- checked, Damaged sidewalk, Image model, 0.87, Radio button|
- not checked, Pothole or street pavement damage, Image model, 0.03, Radio button|
- not checked, Damaged curb or curb ramp, Image model, 0.03, Radio button|
- Something else, See all 17 categories, , Button|
- SF Public Works|
- Use this category, Button|
- Double-tap to activate|Cancel, Button|Double-tap to activate|

## Map screen (7 reports, 5 places on the live map)
- On open: Google Map / Double-tap to activate

### Swipe-right order
- Unlabelled||Double-tap to activate|
- Unlabelled||Double-tap to activate|
- Unlabelled||Double-tap to activate|
- Unlabelled||Double-tap to activate|
- Unlabelled||Double-tap to activate|
- San Francisco, Heading|
- 7 reports · 5 places|
- Public Works, 4 reports|
- SFMTA, 2 reports|
- SFPUC, 1 reports|
- Other, 0 reports|
- Number on a pin = reports within 75 m. A ring groups nearby places; tap it to zoom in.|
- REPORT, Tab|Double-tap to activate|
- selected, MAP, Tab|
- Double-tap to activate|ABOUT, Tab|Double-tap to activate|
- Tools, Image|

### Selecting a pin with TalkBack
- Explore by touch on the 3-report pin: Unlabelled||Double-tap to activate|
- Double-tap (activate): SF Public Works|
- The card opened and focus moved to its title (screenshot shows the focus box on SF Public Works)

### Cluster card, swipe-right order (no +1 activated)
- Plus 1 open city report nearby|
- +1 added once on this map|
- ISSUE|
- Pothole or street pavement damage resident's pick|
- UNIT|
- Street and Sewer Repair|
- WHY|
- The usual agency for this category in SF's own 311 history. Picked by the resident. The model's top guess was Damaged sidewalk, 0.41. Claude agreed with the category|
- LOCATION|
- Address the resident typed · 1995 Mission St|
- MODEL|
- Seeded demo report · report in English|
- +1 this report. Plus one: I see the same issue here, Button|
- Report it too, Button|Double-tap to activate|
- +1 counts on this map only. To tell the city, file on sf311.org.|
- REPORT, Tab|Double-tap to activate|

### Closing the card with TalkBack
- Explore by touch on the handle: Close, Button|Double-tap to activate|
- Double-tap (activate): |San Francisco|Google Map|San Francisco, Heading|
- Focus ended on the heading (screenshot shows the focus box on San Francisco)

## About screen
- On open: ABOUT|

### Swipe-right order
- Photograph a street problem. Fixline works out who usually handles it., Heading|
- WHAT IT DOES, Heading|
- 01|
- Reads your photo and names the problem, one of 17 categories, with a confidence score. When it isn't sure, it says so and shows its best guesses.|
- 02|
- Names the agency that usually handles that kind of problem, from San Francisco's own 311 history.|
- 03|
- Checks for open city reports of the same kind within 75 m, and how long similar problems usually take to fix.|
- 04|
- Claude writes the report in your language, with an English copy for the city, and flags anything dangerous.|
- 05|
- Adds it to the live map if you choose. Pins are colored by agency, 4 groups.|
- WHAT IT DOES NOT DO, Heading|
- It never files for you. Copy the report into sf311.org or the SF311 app.|
- It is not a City service. Agencies decide what gets fixed and when.|
- It is not for emergencies. Call 911 if someone is in danger.|
- Routing can be wrong. Every result lists the signals behind it.|
- It never stores your photo. The map keeps the category, agency, location, an English title and how the decision was made.|
- HOW ACCURATE IS IT?, Heading|
- SEALED TEST · ONE RUN|
- 78.0%|
- Its top guess matches the category the 311 report was filed under.|
- 95% interval 76.3% to 79.3%|
- 91.8%|
- The filed category is among its top 3 guesses.|
- 75.1%|
- Top guess, weighted to the mix of problems San Francisco residents actually report.|
- 68.6%|
- Photos it answers on its own. For the rest it shows its best guesses and you choose.|
- 89.5%|
- Matches the filed category when it answers on its own.|
- Measured once on 4,372 San Francisco 311 photos kept out of training and tuning, 257 to 258 of each category. Filed categories are sometimes wrong, so these compare it with what was filed, not with a perfect answer. Read from reports/final_eval.json (ens2-siglip2-dinov2-s13, 2026-12-02).|
- Data: DataSF 311 Cases. Grew out of Cal Hacks 13.0, Oct 2026. Not affiliated with the City of San Francisco. v1.0.0|
- REPORT, Tab|Double-tap to activate|
