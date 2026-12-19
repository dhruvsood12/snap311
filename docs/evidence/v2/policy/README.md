# Privacy and Terms screens, device evidence (PR #204)

Head under test: b8b3d88ddcb763036ea7236abd6d3dd2c7344fa1 (feat/v2-policy-screens). App: mobile/ (Expo SDK 58) in Expo Go on the iPhone 17 Pro Simulator (F9C88BAE, iOS 26.3), served by a private Metro on port 8091 started from the worktree's mobile/ with `CI=1 EXPO_PUBLIC_API_BASE_URL= EXPO_PUBLIC_CONVEX_URL= ./node_modules/.bin/expo start --port 8091 --offline`. Mock mode: no API, no Convex client, no live map reads or writes. The screens were opened by deep link (`xcrun simctl openurl booted exp://127.0.0.1:8091/--/privacy` and `/--/terms`), since About has no link yet. Appearance and content size via `xcrun simctl ui`, shots via `xcrun simctl io screenshot`, downscaled with `sips -Z 1400`.

Settings at boot: appearance light, content size large, Reduce Motion off. All restored at the end (light, large, off); the simulator was shut down.

## Shots
- `ios-privacy-top-light-default.png`, `ios-privacy-top-dark-default.png`: Privacy, top, default text. Title, operator line, date, intro, and the first group "The short version" with dash bullets.
- `ios-receives-light-default.png`, `ios-receives-light-ax5.png`: "Who receives what" at default and at accessibility-extra-extra-extra-large. At AX5 the dash sits on the first line of each bullet (the dash baseline matches the first text line in both bullets visible), and the text wraps beside it.
- `ios-livemap-light-default.png`: "The live map" section, default, light.
- `ios-companies-light-default.png`: "Other companies' policies", default, light. Tapping "Apple privacy policy" left the app and opened apple.com in the simulator's browser (Expo Go showed as the back target in the status bar). No screenshot of the site is committed. Tapping the back target in the status bar returned to the same scroll position.
- `ios-terms-top-light-default.png`, `ios-terms-top-dark-default.png`: Terms, top, default.
- `ios-reducemotion-frames.png`: see item 7.

## Item 6: VoiceOver, read from the accessibility tree and source
Headings (Header trait), in page order: "Privacy Policy" (title), "The short version", "What we collect", "Who receives what", "The live map", "Your photo on your phone", "How long we keep it", "What we don't do", "Your choices", "Your California privacy rights", "Children", "Protecting your information", "Changes to this policy", "Contact", "Other companies' policies". That is the title plus 14 sections. I scrolled the page in screens and did not see a gap between the end of "Who receives what" (the Convex row) and the row beginning "Nothing goes to your city's 311 service", so I cannot say whether a heading sits there; the headings above were each read from the tree.

One bullet as spoken: each bullet is one accessibility element whose label is the text alone, with the dash left out. For example, "Nothing goes on the live map unless you tap Add to map, and anyone can see what's on it." (In PolicyScreen.tsx, `accessible accessibilityLabel={row.text}`.) The tree lists these as plain elements with no role.

One link: role Link, label "Apple privacy policy". Its hint is "Opens in your browser." in source (`EXTERNAL_HINT`, set as `accessibilityHint` with `accessibilityRole="link"`). The simulator's tree dump does not print hints, so the hint is confirmed from source, not read off the tree. The footer "Read the Terms of Use" is a Button.

The back control reads "Back. Privacy" on Privacy and "Back. Terms" on Terms.

## Item 7: Reduce Motion and the footer link
Reduce Motion was turned on with `xcrun simctl spawn booted defaults write com.apple.Accessibility ReduceMotionEnabled -bool true` plus a notify post; Settings > Accessibility > Motion then showed Reduce Motion = on. I opened Privacy by deep link, scrolled to the footer, started `simctl io recordVideo`, and tapped "Read the Terms of Use" (router.replace). I extracted frames every 50 ms from the recording.

Observed: Terms did NOT fade in. It slid in horizontally from the right over about 0.4 s, pushing Privacy off to the left, which is the default stack transition. `ios-reducemotion-frames.png` shows nine frames of the transition left to right: Privacy, Privacy shifting left, then Terms taking over from the right edge. A cross-fade would show both screens overlaid in place with no horizontal movement.

Likely cause, from reading PolicyScreen.tsx (not tested by changing code): the screen sets `animation: reduceMotion ? 'fade' : 'default'` in a `Stack.Screen` option, and `useReduceMotion()` starts as false and only becomes true after an async `isReduceMotionEnabled()` call resolves, so on the first render of Terms the option is 'default' and the transition starts before it updates. One earlier tap, with no frames recorded, also ended on Terms with no visible difference. This was one recorded run.

Reduce Motion was turned back off afterwards (Settings showed 0, defaults 0).

## Not done
- No device check of the hint text itself (see item 6).
- The slide result for item 7 is a single recorded run.

## Cleanup
Expo Go terminated, Metro stopped by its PID, no simulator location was set for this PR's shots, appearance light and content size large restored, Reduce Motion off, simulator shut down.
