# Running Fixline on a physical phone

Status: not done yet (`docs/STATUS.md`, "Waiting on Dhruv"). So far the app has run only in the iOS Simulator and the Android emulator. This page is how to run it on your own iPhone or Android phone in Expo Go, against the real model on this Mac, and what to check.

Never commit or post your Mac's address, a tunnel URL or a screenshot that shows one. A reachable API can be used by anyone who has the address.

## 1. Before you start
- The phone and the Mac are on the same Wi-Fi, and it's a network you trust (home, not a café). For Android over USB, see §3b instead.
- Expo Go is installed on the phone and supports SDK 58 (Expo Go, then Settings, lists the supported SDKs).
- The Mac is plugged in with the lid open.
- `mobile/.env` already has `EXPO_PUBLIC_CONVEX_URL`, so the Map tab works. You don't need to edit `mobile/.env` for this run.

## 2. Start a phone-reachable API (keyless)
The shared API listens on `127.0.0.1:8000`, which the phone can't reach. Start a second copy on port 8001, bound only to the Mac's Wi-Fi address. It has no Anthropic key, so it can't spend credit:
```bash
cd /Users/dhruvsood/snap311 && unset ANTHROPIC_API_KEY && CLASSIFIER=model MODEL_ARTIFACT_DIR=artifacts/ens2-siglip2-dinov2-s13 SNAP311_ENV=/nonexistent/snap311-api-runs-without-a-key.env .venv/bin/python -m uvicorn serve.app:app --host "$(ipconfig getifaddr en0)" --port 8001
```
- If macOS asks whether Python may accept incoming connections, allow it for this run.
- This loads a second copy of the model. If memory is tight, ask Claude to stop the shared API first.
- `ipconfig getifaddr en0` prints the Wi-Fi address. If it prints nothing, your Wi-Fi interface has another name: try `en1`.

Check it from the Mac in a second terminal tab:
```bash
curl -s "http://$(ipconfig getifaddr en0):8001/health"
```
`model_version` should be `ens2-siglip2-dinov2-s13` and `report_ready` should be `false`.

## 3. Start Expo
### 3a. iPhone or Android on the same Wi-Fi
The API address is passed for this run only, so `mobile/.env` stays as it is:
```bash
cd /Users/dhruvsood/snap311/mobile && EXPO_PUBLIC_API_BASE_URL="http://$(ipconfig getifaddr en0):8001" npx expo start --lan --clear
```
Scan the QR code: on iPhone with the Camera app, on Android from inside Expo Go. `--clear` matters, because `EXPO_PUBLIC_` values are baked in when the bundle is built.

### 3b. Android over USB (no Wi-Fi exposure)
With USB debugging on, the phone can reach the Mac's own `127.0.0.1`, so the shared keyless API on port 8000 is enough and §2 isn't needed:
```bash
~/Library/Android/sdk/platform-tools/adb reverse tcp:8081 tcp:8081 && ~/Library/Android/sdk/platform-tools/adb reverse tcp:8000 tcp:8000
```
```bash
cd /Users/dhruvsood/snap311/mobile && EXPO_PUBLIC_API_BASE_URL="http://127.0.0.1:8000" npx expo start --localhost --clear
```
If Expo picks a port other than 8081, run the first `adb reverse` again with that port. Then open the project in Expo Go.

## 4. What to check
Take screenshots on the phone as you go. Note the phone model and OS version.

1. **Permissions:** the first Take photo asks for the camera, and the first location fix asks for location. Allow both. On iPhone, do one run with Precise Location off too (Settings, Expo Go, Location), and note what the location line shows.
2. **Camera:** take a photo of a real street problem. The thumbnail shows on the capture screen.
3. **Location:** the line shows an address or coordinates, a ± accuracy, and the source tag GPS.
4. **Gallery with location:** choose a photo that has location data. The source tag reads EXIF.
5. **Typed address:** clear the location, type a San Francisco address, and use it. The tag reads Address.
6. **Note:** type a note containing `%20`, for example `see https://example.org/a%20b`. After Identify, the copy button on the result screen should paste it back unchanged (fixed in #46; before that it came back with a space).
7. **Identify:** the steps run (Photo prepared, Image model, then the result). The header shows your photo, and the category, agency and confidence look plausible. No "Mock data" label appears under the title.
8. **Low confidence:** for a non-street photo, for example a coffee cup, the app should ask you to choose the category instead of giving a confident wrong answer.
9. **City context:** nearby open reports and typical fix times load, or the screen says plainly that they were skipped.
10. **Report:** with the keyless API the report writer is off, so you should see the fallback, with a copy button and Open sf311.org. That is the expected result here. Open sf311.org only opens the city's site: don't submit anything there.
11. **Map tab:** the map loads, clusters show when zoomed out, and +1 on an existing report raises its count.
12. **Android only:** hardware back while the model is still running returns to the capture screen without a crash.

A real Claude report on the phone spends credit. Do it only as a separate, agreed step, on a temporary keyed instance that is stopped right after, as on Nov 27 (`docs/STATUS.md`).

## 5. After
- Stop the §2 API and Expo with Ctrl-C. For §3b, also run `~/Library/Android/sdk/platform-tools/adb reverse --remove-all`.
- Send Claude the phone model, OS version, the checklist results and anything that looked wrong. Claude records them in `docs/STATUS.md` and the README's known limits, and opens fix PRs.
