# mobile/

The Fixline app for iOS and Android: Expo SDK 58, Expo Router, TypeScript. It works in San Francisco, Los Angeles and San Diego. Elsewhere in California it names the problem and the city or county to report it to, with no check for open reports and no written report, and with a link only where someone has read the place's report page. Live map data comes from Convex (functions in [`../convex/functions`](../convex/functions)), and what the app adds to the map goes through the API.

## Run it
```bash
cd mobile
npm install
npx expo start
```
- **iOS Simulator:** press `i` in the Expo terminal. It reaches an API on this Mac at `http://127.0.0.1:8000`.
- **Android emulator:** run `adb reverse tcp:8000 tcp:8000` first so the emulator reaches the API at `127.0.0.1:8000`, then press `a`.
- **Phone:** install **Expo Go** (a version that supports SDK 58) and scan the QR code: iPhone with the Camera app, Android from Expo Go. A real iPhone also needs the same Expo account on both sides ([docs/PHONE_RUN.md](../docs/PHONE_RUN.md#1-before-you-start)). For a phone on the same Wi-Fi as this Mac, with the real model and no Claude key, follow [docs/PHONE_RUN.md](../docs/PHONE_RUN.md). If the network blocks it, `npx expo start --tunnel` carries the app bundle, but the phone still needs a reachable API.
- **Type-check and tests:** `npm run typecheck` and `npm test`
- **Without the API:** leave `EXPO_PUBLIC_API_BASE_URL` unset and the app runs on `../contracts/examples`, with a *Mock data: no model or Claude call* badge. It never switches to mock data on its own. Set `EXPO_PUBLIC_API_BASE_URL` in `mobile/.env` to use the real `/classify`, `/context` and `/report`. Never commit a tunnel URL: `/report` spends the host's Anthropic credit.

## Live map (Convex)
- **Local, no login (simulator only):** in `convex/`, run `CONVEX_AGENT_MODE=anonymous npx convex dev`, then put `EXPO_PUBLIC_CONVEX_URL=http://127.0.0.1:3210` in `mobile/.env` and restart Expo. The app can read this map but not add to it, because the API sends writes only to an `https://<name>.convex.cloud` deployment.
- **Cloud (needed for a real phone):** in `convex/`, run `npx convex login`, then `npx convex dev --configure new --dev-deployment cloud`, and put the printed `CONVEX_URL` in `mobile/.env` as `EXPO_PUBLIC_CONVEX_URL`. To add to it as well, the API and the deployment need the same key of 32 to 256 characters: `MAP_WRITE_KEY` in the deployment's environment variables and in the API's settings, with the deployment's address there as `MAP_CONVEX_URL` ([serve/README.md](../serve/README.md), Live-map writes). Without them the map still shows, but Add to map and +1 fail.
- Without `EXPO_PUBLIC_CONVEX_URL` the app still works; Add to map is hidden and the Map tab says it isn't connected.
- Add to map appears after a report is written, which happens only in San Francisco for now. The report also needs a map point, and it can't be marked as not a city issue, as an emergency or as an encampment.
- `reports:clusters` groups same-category reports within 160 m, and never a demo report with a real one (`DUPLICATE_RADIUS_M` in `../convex/functions/reports.ts`). The pin shows its work group's symbol and color, and the count. The card shows the category, the day and, in San Francisco, the agency that usually handles that category. Every point is rounded to about 100 m. *+1 this report* (*Same issue? +1* on a single pin) adds a count that stays on this map, except on a demo place.
- Zoomed out, nearby pins of any category merge into an area ring with the total (`groupIntoAreas` in `src/app/(tabs)/map.tsx`); tapping it zooms in.
- Add to map and +1 go to the API, never straight to Convex: `POST /map/save` and `/map/confirm` (`mapSave` and `mapConfirm` in `src/api/http.ts`, served by `../serve/mapwrite.py`). The app rounds the point to three decimals first (`saveBody` in `src/mapWrite.ts`), and every write carries a request id, kept for Retry until the map answers, so a repeat is counted once. Without `EXPO_PUBLIC_API_BASE_URL` the app says it can't add to the live map, and the place card shows no +1.
- The whole deployment accepts 20 saves and 60 +1s a minute (`LIMITS` in `../convex/functions/writeLimits.ts`), and the API caps each network and all callers together (`LIMITS` and `GLOBAL_LIMITS` in `../serve/mapwrite.py`). Past a cap, Add to map says "The map is busy. Try again in {wait}." or, for one network, "Too many reports were added to the map from your network. Try again in {wait}, or copy this report and file it ...", with the wait from the API's Retry-After (`mapBusyText` and `mapSaveLimitedText` in `src/a11yText.ts`), and keeps *Retry add to map*. A blocked +1 shows *Retry +1*, with the reason in the line under the buttons.

## Location
- **Library photo:** uses the GPS stored in the photo (EXIF from the picker). On iOS this works with limited photo access, so the app never asks for photo-library permission. On Android (checked on the emulator) the system photo picker doesn't pass the photo's GPS to the app, so a library photo uses the phone's location. Any library photo whose GPS can't be read shows "This photo's location couldn't be read, so Fixline used your phone's. If you took the photo somewhere else, change the location.", or a warning if the phone is outside California (`phoneForPhotoNote`, `outsideNote` in `src/place.ts`; evidence in `../docs/evidence/android/library-gps/`).
- **Camera photo, or a photo with no GPS:** uses the phone's current location. On Android, if the resident declines Google's Location Accuracy prompt, the app waits up to 10 s for a GPS fix without it, then uses a last fix under 2 minutes old (`GPS_ONLY_WAIT_MS`, `LAST_FIX_MAX_AGE_MS` in `src/location.ts`).
- **Location off, or wrong:** the resident types an address. It is geocoded and placed only inside California (`geocodeAddress` in `src/location.ts`). With no city typed, the three cities are tried first, and each match shows its city. A city's or county's name alone is refused; a landmark is fine. An address that can't be placed is used as text only after the resident confirms it is in San Francisco. It then has no map point, so there is no open-reports check and no add to map.
- The location line always says which source it used ("from the photo", "your location", "address you entered").
- **Elsewhere in California:** a location outside San Francisco, Los Angeles and San Diego is accepted, with a note that Fixline only names the problem and the city or county there (`elsewhereNote` in `src/place.ts`). Result shows no agency or link until the server names the place, and says so if it can't (`placeKnown` in `src/cityService.ts`). A place gets a link only when the API's answer has `takes`, the kinds of problem its page named (`pageRead` in `src/filing.ts`).
- **Outside California:** a photo or phone location outside the state shows "Outside California" and a note to enter an address in California. Identify stays off until the resident enters one, or a new photo or phone location inside the state is found (*Use my location instead*, or a new photo).
- **How it decides:** `PLACE_CITIES` and `inCalifornia` in `src/place.ts`. The three cities are outlines built by `../scripts/build_city_outlines.py`. San Francisco's is not simplified, so no neighbour is taken for it (#319). Los Angeles's and San Diego's are simplified with a 50 m tolerance, so a point up to about that far outside them can count as the city until the server answers, and stays that way if the lookup fails. The old San Francisco box is kept only for live map entries that carry no city. The server then checks the place again from the point.

## Route params
expo-router decodes route params twice, so a `%` in a param is changed on the way. Never route a file URI, or anything that can contain `%`, through params. Put it in `src/handoff.ts` and route only the token.

## Tested on
- **iOS Simulator (iPhone 17 Pro), Expo Go,** against the real model, each city's open data and the Convex map. v2.0 was checked in all three cities ([device pass](../docs/evidence/v2/rc-pass/README.md)).
- **Android 16 emulator, Expo Go:** the same pass in all three cities. Earlier runs checked location, photo handling and the camera, the camera only with the emulator's virtual scene ([docs/STATUS.md](../docs/STATUS.md)).
- **A real Claude report:** the README's v2.0 recording shows one, written in San Francisco in the iOS Simulator on December 21, 2026 ([what is real](../docs/OVERVIEW.md#what-is-real-and-what-is-mocked)).
- **Not tested:** a full run on a physical phone, and VoiceOver beyond the 911 card's title ([the check on an iPhone](../docs/evidence/v2/ios-911-2026-12-24/README.md#part-6-voiceover-on-dhruvs-iphone)). The screens for places outside San Francisco, Los Angeles and San Diego came after v2.0.1 and weren't in the copy on that iPhone. They have only been seen in the iPhone Simulator, at `09b86c4` and `c582355`, and in part on the Android emulator, at `c582355`, both on December 24, 2026.

## Layout
- `src/app/(tabs)/`: the tab screens. `index.tsx` is Report (capture), plus `map.tsx` and `about.tsx`.
- `src/app/result.tsx`: the result screen, pushed over the tabs. `welcome.tsx`, `privacy.tsx` and `terms.tsx` sit beside it.
- `src/api/`: contract types, the mock, and the HTTP client for `/classify`, `/context`, `/report`, `/jurisdiction`, `/map/save` and `/map/confirm`.
- `src/components/`: shared, non-route components.
- **Where:** `src/location.ts` (photo GPS, phone GPS, and geocoding kept to California) and `src/place.ts` (`PLACE_CITIES`, `cityAt` and `inCalifornia`, a coarse outline of the state, which together decide readiness; `pacificDate`). `src/jurisdiction.ts` has `getJurisdiction` for `/jurisdiction`, which returns null for any answer that doesn't fit the contract. No screen calls it yet.
- **City services:** `src/cityService.ts` (MyLA311's and Get It Done's request types) and `src/filing.ts` (the filing link, phone and wording from the API's answer).
- **Categories and map:** `src/categories.ts` (the categories, the San Francisco agency names, and `groupOf` for the five kind-of-work groups), `src/groupMarks.ts` (each group's symbol and color), `src/mapPlace.ts` (what a pin and its card say) and `src/live.ts` (the Convex client and map types).
- **The rest:** `src/photo.ts` (photo preparation and cleanup), `src/handoff.ts` (in-memory handoff to the result screen), `src/languages.ts`, `src/policyText.ts` (the privacy and terms text) and `src/theme.ts`.
- Always add packages with `npx expo install <pkg>` so the versions match SDK 58.
