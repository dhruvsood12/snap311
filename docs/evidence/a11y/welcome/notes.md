# First-open welcome (D5)

Checked on 2026-12-09 with Expo Go on the iOS Simulator (iPhone 17 Pro, iOS 26.3). Metro started with `--clear` after #112 (RN 0.88.1).

- **iOS:** the default text size ("large") and AX5 ("accessibility-extra-extra-extra-large"), at 97417d9.
  - Card 3's copy changed in ee6f83c, an accuracy fix from the final review, and `ios-03`, `ios-12` and `ios-13` were retaken there.
  - `ios-09` still shows the earlier card 3 wording. It is there for the Done label.
- **Android:** TalkBack on fixline_talkback; see the TalkBack section.

The app ran on its mock API (no API URL), and nothing was written to the live map.

## Found on the device and fixed (97417d9)

The first run showed the top row ("1 OF 3", Skip) under the status bar, and Next on the home indicator. Inside a full-screen modal, react-native-safe-area-context's `SafeAreaView` measured zero insets. The screen now pads with `useSafeAreaInsets()`, the window insets. Every screenshot here is after that fix.

## iOS, default size

- `ios-01-card1-default.jpg`: the first open shows card 1 over the Report tab. The position "1 OF 3" is on the left, Skip on the right, Next at the bottom.
- `ios-02-card2-default.jpg`: card 2 with Back and Next.
- `ios-03-card3-default.jpg`: card 3 with the final copy. Its last button reads Get started.
- `ios-04-get-started-closes-to-report.jpg`: Get started closes it onto the Report tab.
- `ios-05-camera-opens-after.jpg`: Take photo still opens the camera after the welcome. Expo Go already had camera permission, so no prompt appeared. Nothing was taken; the camera was cancelled.
- `ios-06-reload-no-welcome.jpg`: after a full reload the app opens on Report with no welcome, so the flag persisted.
- `ios-07-about-entry.jpg`: About shows "How Fixline works" under its heading.
- `ios-08-from-about-close.jpg`, `ios-09-from-about-done.jpg`: opened from About, the buttons read Close and Done.
- `ios-16-about-photo-line.jpg` (at 6b5f509): About's "What it does not do" now matches card 3. Fixline doesn't save your photo; it sends the photo and location to its server and to Claude; the live map never stores the photo and keeps the report's language. It used to say "It never stores your photo".

## iOS, AX5

To show a first open at AX5 after the flag was set, `welcomeStore.ts` was temporarily changed to a different flag file name (`welcome-seen-ax5-evidence`). It was reverted with `git checkout -- mobile/src/welcomeStore.ts`. Afterwards `git status` showed only this evidence folder.

- `ios-10-card1-ax5.jpg`, `ios-11-card2-ax5.jpg`: cards 1 and 2 fit at AX5, with Back and Next side by side.
- `ios-12-card3-ax5-top.jpg`, `ios-13-card3-ax5-end.jpg`: card 3 with the final copy at AX5. It scrolls, and its end is readable above the buttons. Get started wraps onto two lines. These were reached through the deep link `exp://localhost:8086/--/welcome`.
- `ios-14-skip-closes-ax5.jpg`: Skip closes it. It had opened over the About tab, because the flag change remounted the tabs while About was showing.
- `ios-15-from-about-ax5.jpg`: opened from About at AX5, the top button reads Close.

## TalkBack (fixline_talkback)

fixline_talkback (1080×2400), Expo Go, TalkBack with VERBOSE logging. The welcome had never run on this emulator, so it opened on first launch.

The run was at 97417d9. The Escape test used an `onKeyDown` handler that was tried and then removed in ee6f83c. The fix pass in ee6f83c doesn't change what Android shows or reads, except for card 3's body text.

- **On open** (`android-01-talkback-open-heading-focus.jpg`), TalkBack's focus box is on the card 1 heading.
  - Log: `Speaking fragment text="Snap a street problem, 1 of 3"` then `"Heading"`, completed (`returned true`).
  - A copy started by the view-focus event was cut off after 31 ms (`returned false`), so it is heard once.
  - Before that, TalkBack said "Fixline SF" from the Report tab underneath, as the app opened.
- **Next** (explore to Next, double tap), `android-02-talkback-card2.jpg`: focus moves to "You decide what gets sent, 2 of 3. Heading", completed and heard once.
  - Card 2 to 3 behaves the same: "Your photo and location, 3 of 3. Heading". Its first copy was flushed 6 ms after it started, and the full one ran 2.7 s.
  - The Next → Get started label change is not read on its own. Its utterance was interrupted by the heading.
- **Android back on card 2** (`android-03-back-closes-to-report.jpg`): the whole welcome closes, not just one card. TalkBack lands on "Fixline SF, Heading" on the Report tab.
- **From About**, via the deep link `exp://localhost:8086/--/welcome?from=about` (`android-04-from-about-close.jpg`): the top button reads Close, and focus starts on the card 1 heading.
- **The Escape key** (`input keyevent 111`, also after Tab had given Close keyboard focus) does nothing on Android.
  - React Native 0.88 delivers View key events only when its native `enableKeyEvents` flag is on (`ReactNativeFeatureFlags.js:358`, off by default), and an app can't turn it on in Expo Go.
  - Android users close the welcome with Back.
  - On iOS, Full Keyboard Access maps Escape to the accessibility escape, which the welcome handles.
- **Restored afterwards:** TalkBack off, the log level back to ERROR, the 8086 reverse removed, and the emulator shut down.

## Not checked

- VoiceOver. The Simulator has none.
  - After the final review, `onAccessibilityEscape` sits on the outer View, which has a background and `collapsable={false}`. The first version was on a layout-only View that Fabric flattens away, so the gesture had nothing to reach.
  - Neither the escape gesture nor where VoiceOver's first focus lands after the fade has been heard on a device.
- A real first install. Expo Go keeps one document folder per project, so "first open" here means "no flag file yet".
- The location and camera permission prompts themselves. Expo Go on this Simulator already had both permissions. The app asks only after Take photo or after a photo is chosen (`index.tsx:163`, `location.ts:125`), which can't happen while the welcome covers the screen.
