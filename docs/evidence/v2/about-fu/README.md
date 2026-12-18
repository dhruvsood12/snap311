# About and Welcome AX5 device evidence (PR #192)

Heads: `ios-about-light-ax5-stats.png` and `ios-about-light-ax5-privacy.png` were retaken at cce90c4 (round 3). `ios-about-light-ax5-privacy-2.png` and both card 3 shots are from 49b4cd2. Card 3's copy and screen (mobile/src/welcome.ts, mobile/src/app/welcome.tsx) are unchanged between 49b4cd2 and cce90c4, and -privacy-2 shows only the end of the paragraph, with no dash and the same line breaks.

App: mobile/ (Expo SDK 58) in Expo Go, served by a private Metro on port 8093 started from the worktree's mobile/ with `CI=1 EXPO_PUBLIC_API_BASE_URL= EXPO_PUBLIC_CONVEX_URL= ./node_modules/.bin/expo start --port 8093 --offline` (both empty): mock mode, no /classify, /context or /report calls, no Convex client. Each run started a fresh Metro after its head was checked out. Each log shows one iOS bundle (1616 modules) and "Unable to resolve manifest assets" warnings from `--offline`, and nothing else.

Expo Go opened on the Report tab. The Welcome shots are the screen reached from About's "How Fixline works" link (/welcome?from=about), so the top right says Close and the last card says Done.

## Device
- iOS only: iPhone 17 Pro Simulator (F9C88BAE), iOS 26.3, Expo Go 58.0.7, opened with `xcrun simctl openurl F9C88BAE exp://127.0.0.1:8093`. `xcrun simctl ui` for appearance and content size (AX5 = accessibility-extra-extra-extra-large), `xcrun simctl io screenshot`. Taps and scrolls via the simulator tool. No Android in this round.

## Settings: recorded originals and restored values
Both runs (49b4cd2 and cce90c4) found and left the same state.
- Recorded after boot, before any change: appearance light, content size large, no simulated location (no location arrow in the status bar; I did not set or clear one). The simulator was shut down before each run.
- Set for the shots: appearance light, content size accessibility-extra-extra-extra-large.
- Restored: appearance light, content size large. Expo Go terminated with `xcrun simctl terminate F9C88BAE host.exp.Exponent`, no other URL reopened, Metro stopped by its PID, simulator shut down again.

## Files
`ios-<about|welcome>-light-ax5-<part>.png`, downscaled with `sips -Z 1400` (644x1400).

- `ios-about-light-ax5-privacy.png` (cce90c4): the top of the privacy row in "What it does not do", with its dash beside the first line ("It doesn't save your photo."). The row above ("Routing can be wrong.") shows a second dash for comparison.
- `ios-about-light-ax5-privacy-2.png` (49b4cd2): the end of the same paragraph ("Older reports on the map may still show an address.") and the bottom of the card. At AX5 the paragraph is about three screens tall; the middle ("...server asks DataSF, the city's open data, for similar reports nearby. The live map never stores the photo...") was checked on device but is not committed, to keep this folder to five files.
- `ios-about-light-ax5-stats.png` (cce90c4): the headline block, stacked as figure, sentence, then the interval line, followed by the StatRows, stacked with the sentence above the figure. The two rows below the frame were checked on device and are stacked the same way.
- `ios-welcome-light-ax5-card3.png` (49b4cd2): Welcome card 3 of 3, "Your photo and location", top of the card, with Back and Done.
- `ios-welcome-light-ax5-card3-bottom.png` (49b4cd2): the end of card 3 ("Older reports on the map may still show an address.") with the card's bottom edge, Back and Done. The middle of the card was scrolled and read on device; it reads in full.

## Headline overlap, fixed in cce90c4
At 49b4cd2 the headline block's interval line ("95% interval ... to ...") wrapped to two lines, and its second line was drawn below the block, over the separator and the first line of the next StatRow. At cce90c4 the headline stacks at large text: the interval still wraps to two lines, but both lines sit inside the block, above the separator, and the next StatRow starts cleanly below it. The block's accessibility frame now ends where the next row's begins.

## The dash at AX5
At 49b4cd2 the 1 pt dash looked hairline-thin beside AX5 text: 60x3 px (20x1 pt) in the full-size capture against an 8 px "I" stem. At cce90c4 it is 60x6 px (20x2 pt), about three quarters of the stem and close to the "t" crossbar, so it reads at text weight; it is still drawn in the fainter text color. It is centred on the first line's cap height (dash rows 674 to 679, cap height about 645 to 709 in the 1206x2622 capture). In the committed 644x1400 PNG it is 3 px tall.
