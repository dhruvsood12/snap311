# Language chips and the kept radiogroup: TalkBack on the dev build, 2026-12-10

- **Build:** the existing dev build `com.anonymous.snap311`, which Design made earlier. It is native, so the language chips use the `LocaleA11yView` overlay. No native build was made or installed for this run. Only the JS came from Metro on 8089, through the build's `debug_http_host`, so this is a JS-level comparison on the same old native build. The base was F-A4's branch, which contains #126. The variants were edits to the working tree only, restored with git afterwards. The fix commit makes the same change as the last variant.
- **Device:** fixline_talkback (emulator-5560), Android API 36.
- **Speech:** taken from TalkBack's VERBOSE log.
- **Gestures:** real TalkBack touch and double-tap, sent as emulator touchscreen events.
- **Afterwards:** the dev build's `debug_http_host` is back to 10.0.2.2:8085, TalkBack is off, the log level is ERROR, the reverse is removed, the font scale is 1.0, and the emulator is shut down.

| Language row | Touch a chip | Double-tap | Result |
|---|---|---|---|
| `accessibilityRole="radiogroup" collapsable={false}` (main after #126) | "not checked. Español. Radio button", then about 30 ms later focus moves to the row: "English, Español, 中文, Filipino, Tiếng Việt, Русский. Radio Group" | nothing is selected | fail |
| `accessibilityRole="radiogroup"` without `collapsable={false}` (before #126; Fabric flattens the row) | "not checked. Español. Radio button", and focus stays | "Report in Spanish" | pass |
| Plain `<View style={styles.languages}>` (this fix) | "not checked. Filipino. Radio button", and focus stays | "Report in Filipino" | pass |

- **Why:** the overlay does not keep TalkBack's hover. Once the row exists as a native view with a role description, TalkBack moves focus to the row. Expo Go has no overlay (its chips are plain Pressables), which is why #126's Expo Go run did not show this.
- **What stays the same:** the chips are radios with their checked state, as before #126. Grouping the language chips waits on the overlay decision.

Screenshots: `android-talkback-01-kept-group-takes-focus.jpg` (focus on the whole row) and `android-talkback-02-fix-chip-selects.jpg` (focus on "Report in Filipino" after the double-tap).
