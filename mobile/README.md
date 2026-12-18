# mobile/

The Fixline app (shown as Fixline SF) for iOS and Android: Expo SDK 58, Expo Router, TypeScript. Live map data comes from Convex (functions in [`../convex/functions`](../convex/functions)).

## Run it
```bash
cd mobile
npm install
npx expo start
```
- **iOS Simulator:** press `i` in the Expo terminal. It reaches an API on this Mac at `http://127.0.0.1:8000`.
- **Android emulator:** run `adb reverse tcp:8000 tcp:8000` first so the emulator reaches the API at `127.0.0.1:8000`, then press `a`.
- **Phone:** install **Expo Go** (a version that supports SDK 58) and scan the QR code: iPhone with the Camera app, Android from Expo Go. For a phone on the same Wi-Fi as this Mac, with the real model and no Claude key, follow [docs/PHONE_RUN.md](../docs/PHONE_RUN.md). If the network blocks it, `npx expo start --tunnel` carries the app bundle, but the phone still needs a reachable API.
- **Type-check:** `npm run typecheck`

- **Without the API:** leave `EXPO_PUBLIC_API_BASE_URL` unset and the app runs on `../contracts/examples`, with a *Mock data · no model or Claude call* badge. It never switches to mock data on its own. Set `EXPO_PUBLIC_API_BASE_URL` in `mobile/.env` to use the real `/classify`, `/context` and `/report`. Never commit a tunnel URL: `/report` spends the host's Anthropic credit.

## Live map (Convex)
- **Local, no login (simulator only):** in `convex/`, run `CONVEX_AGENT_MODE=anonymous npx convex dev`, then put `EXPO_PUBLIC_CONVEX_URL=http://127.0.0.1:3210` in `mobile/.env` and restart Expo.
- **Cloud (needed for a real phone):** in `convex/`, run `npx convex login`, then `npx convex dev --configure new --dev-deployment cloud`, and put the printed `CONVEX_URL` in `mobile/.env` as `EXPO_PUBLIC_CONVEX_URL`.
- Without `EXPO_PUBLIC_CONVEX_URL` the app still works; Add to map is hidden and the Map tab says it isn't connected.
- Add to map appears after a report is written, only when the report has a map point, isn't marked as not a city issue, and isn't an emergency.
- `reports:clusters` groups same-category reports within 75 m; the pin shows the count, and the card shows the agency and why (usual agency for the category, model or resident pick, Claude agreement, location source). *+1 this report* (*Same issue? +1* on a single pin) adds a count that stays on this map.
- Zoomed out, nearby pins of any category merge into an area ring with the total (`groupIntoAreas` in `src/app/(tabs)/map.tsx`); tapping it zooms in.
- The whole deployment accepts 20 saves and 60 +1s a minute (`LIMITS` in `../convex/functions/writeLimits.ts`). Past that, Add to map says "The map is busy. Try again in a minute." (`MAP_BUSY` in `src/live.ts`), and a blocked +1 shows *Map busy · retry*.

## Location
- **Library photo:** uses the GPS stored in the photo (EXIF from the picker). On iOS this works with limited photo access, so the app never asks for photo-library permission. On Android (checked on the emulator) the system photo picker doesn't pass the photo's GPS to the app, so a library photo uses the phone's location. Any library photo whose GPS can't be read shows "This photo's location couldn't be read, so Fixline used your phone's. If you took the photo somewhere else, change the location.", or the outside-San-Francisco warning if the phone is outside the city (`phoneForPhotoNote`, `outsideNote` in `src/place.ts`; evidence in `../docs/evidence/android/library-gps/`).
- **Camera photo, or a photo with no GPS:** uses the phone's current location. On Android, if the resident declines Google's Location Accuracy prompt, the app waits up to 10 s for a GPS fix without it, then uses a last fix under 2 minutes old (`GPS_ONLY_WAIT_MS`, `LAST_FIX_MAX_AGE_MS` in `src/location.ts`).
- **Location off, or wrong:** the resident types an address. It is geocoded and placed only inside San Francisco (`inSanFrancisco` in `src/place.ts`). One that can't be placed is sent as text with no map point, so there is no open-reports check and no add to map.
- The location line always says which source it used ("from the photo", "your location", "address you entered").
- **Outside San Francisco:** a photo or phone location outside the city shows "Outside San Francisco" and a note to enter a San Francisco address. Identify stays disabled until the resident enters an address, or a new photo or phone location inside San Francisco is found (*Use my location instead*, or a new photo). "Inside" is the `SF_BOUNDS` box in `src/place.ts` without the Marin Headlands, the same `inSanFrancisco` check typed addresses use.

## Route params
expo-router decodes route params twice, so a `%` in a param is changed on the way. Never route a file URI, or anything that can contain `%`, through params. Put it in `src/handoff.ts` and route only the token.

## Tested on
- **iOS Simulator (iPhone 17 Pro), Expo Go,** against the real model, live DataSF context and the Convex map ([docs/STATUS.md](../docs/STATUS.md)).
- **Android 16 emulator (Pixel 7, Expo Go 58.0.5):** location, photo handling and the camera path, the camera only with the emulator's virtual scene ([docs/STATUS.md](../docs/STATUS.md)).
- **Not tested:** a physical phone, and a real Claude report in the current app.

## Layout
- `src/app/(tabs)/`: the tab screens. `index.tsx` is Report (capture), plus `map.tsx` and `about.tsx`.
- `src/app/result.tsx`: the result screen, pushed over the tabs.
- `src/api/`: contract types, the mock, and the HTTP client for `/classify`, `/context`, `/report` and `/jurisdiction`.
- `src/components/`: shared, non-route components.
- `src/location.ts` (EXIF, phone GPS, SF-bounded geocoding), `src/place.ts` (`inSanFrancisco`, the San Francisco check that decides readiness; `inCalifornia`, a coarse California outline that nothing gates on yet; `pacificDate`), `src/jurisdiction.ts` (`getJurisdiction` for `/jurisdiction`, null for any answer that doesn't fit the contract; no screen calls it yet), `src/photo.ts` (photo preparation), `src/handoff.ts` (in-memory handoff to the result screen), `src/live.ts` (the Convex client and map types), `src/categories.ts` (the agency pins, and `groupOf` for the five kind-of-work groups), `src/languages.ts`, `src/theme.ts`.
- Always add packages with `npx expo install <pkg>` so the versions match SDK 58.
