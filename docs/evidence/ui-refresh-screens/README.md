# U-A1 evidence: Report and Result screens after the restyle

iPhone 17 Pro Simulator (iOS 26.3), Expo Go, mock API (no model and no Claude call), Metro from this branch. Location: San Francisco City Hall (simulated). The photo is the validation pothole photo from the README demo set. The iOS photo picker is never captured, because the shared Simulator's library holds other photos.

| File | Screen |
|---|---|
| l-01-report-empty.jpg | Light. Report tab with no photo: camera tile, Take photo and Choose photo, Step 1 of 2 |
| l-02-report-photo.jpg | Light. Report tab with a photo: one chip (Phone, coordinates), the location on two lines, Change aligned with its row, Note (optional) 0/500 |
| l-03-picker.jpg | Light. Below the floor, so What is this? with the radio list and the Routes to card with a Model pick badge |
| l-04-result-top.jpg | Light. Result: category with confidence bar, Routed to card, then the check card: count, Same issue / Different radios (Different chosen), Typical fix |
| l-05-result-panel.jpg | Light. Why this route as a property panel, Write my report, Copy details and Open sf311.org |
| l-06-result-report.jpg | Light. The report in a card under "Your report in English", Copy report, Add to map, Open sf311.org |
| d-02-report-photo.jpg | Dark. Report tab with a photo (the note field shows its focus ring) |
| d-04-result-top.jpg | Dark. Result top and the check card |
| d-06-result-report.jpg | Dark. Property panel and the report card |
| x-01-report-empty.jpg | AX5 (largest text). Empty state: no corner brackets, so nothing overlaps the photo buttons |
| x-02-report-photo.jpg | AX5. Chip inside the photo, the location wraps, Change centred on its row |
| x-02b-report-bottom.jpg | AX5. Language row, note, Identify |
| x-03-picker.jpg | AX5. What is this? list |
| x-03b-picker-routes.jpg | AX5. Routes to card after a pick |
| x-04-result-top.jpg | AX5. Category, Routed to, the count wraps below its label |
| x-04b-result-choices.jpg | AX5. Same issue / Different radios and Typical fix |
| x-05-result-panel.jpg | AX5. Property rows stack the key above the value |

Not shown: the Call 911 card and the fault cards. The mock API never returns an emergency, a classify error or a failed duplicate check, so they can't be reached without a code change. Their structure and labels are covered by the source guards in mobile/scripts/a11y.test.mjs, and Call 911 now uses DestructiveButton at a height of 56.

The accessibility tree read on the device confirms the reading order on the Result screen: the duplicate count, then its two radios, then the fix time, then Why this route. Each property row is one element named "Key: value, detail".
