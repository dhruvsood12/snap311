import * as Location from 'expo-location';
import { Platform } from 'react-native';
import { type CityId, PLACE_CITIES, type PlaceCity, type Point, cityAt } from './place';

export type LocationSource = 'gps' | 'photo' | 'typed';

export type GeoFix = {
  lat: number;
  lng: number;
  accuracy: number | null;
  address: string | null;
  source: LocationSource;
};

type Coordinates = { lat: number; lng: number; accuracy: number | null };

function formatAddress(place: Location.LocationGeocodedAddress | undefined) {
  if (!place) {
    return null;
  }
  const street = place.street ? [place.streetNumber, place.street].filter(Boolean).join(' ') : null;
  const name = place.name && !/^\d+$/.test(place.name) ? place.name : null;
  return street || name || place.city || place.region || null;
}

async function addressAt(lat: number, lng: number) {
  const places = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng }).catch(() => []);
  return formatAddress(places[0]);
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string') {
    const [numerator, denominator] = value.split('/').map(Number);
    const result = denominator ? numerator / denominator : numerator;
    return Number.isFinite(result) ? result : null;
  }
  return null;
}

function toDegrees(value: unknown): number | null {
  const parts = Array.isArray(value)
    ? value.map(toNumber)
    : typeof value === 'string' && value.includes(',')
      ? value.split(',').map(toNumber)
      : [toNumber(value)];
  if (parts.length === 0 || parts.some((part) => part === null)) {
    return null;
  }
  const [degrees, minutes = 0, seconds = 0] = parts as number[];
  return Math.abs(degrees) + minutes / 60 + seconds / 3600;
}

function signed(degrees: number, ref: unknown, raw: unknown) {
  const negative = ref === 'S' || ref === 'W' || (typeof raw === 'number' && raw < 0);
  return negative ? -degrees : degrees;
}

export function exifCoordinates(exif: Record<string, unknown> | null | undefined): Coordinates | null {
  if (!exif) {
    return null;
  }
  const gps = (exif['{GPS}'] ?? {}) as Record<string, unknown>;
  const rawLat = gps.Latitude ?? exif.GPSLatitude;
  const rawLng = gps.Longitude ?? exif.GPSLongitude;
  const lat = toDegrees(rawLat);
  const lng = toDegrees(rawLng);
  if (lat === null || lng === null || (lat === 0 && lng === 0) || lat > 90 || lng > 180) {
    return null;
  }
  return {
    lat: signed(lat, gps.LatitudeRef ?? exif.GPSLatitudeRef, rawLat),
    lng: signed(lng, gps.LongitudeRef ?? exif.GPSLongitudeRef, rawLng),
    accuracy: toNumber(gps.HPositioningError ?? exif.GPSHPositioningError),
  };
}

export async function photoLocation(exif: Record<string, unknown> | null | undefined): Promise<GeoFix | null> {
  const coordinates = exifCoordinates(exif);
  if (!coordinates) {
    return null;
  }
  return { ...coordinates, address: await addressAt(coordinates.lat, coordinates.lng), source: 'photo' };
}

const LAST_FIX_MAX_AGE_MS = 120_000;
const GPS_ONLY_WAIT_MS = 10_000;

function settleWithin<T>(promise: Promise<T>, timeoutMs: number) {
  return new Promise<T | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });
}

async function currentPosition() {
  try {
    return await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  } catch (error) {
    if (Platform.OS !== 'android') {
      throw error;
    }
    const fromGps = await settleWithin(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High, mayShowUserSettingsDialog: false }),
      GPS_ONLY_WAIT_MS,
    );
    return fromGps ?? (await Location.getLastKnownPositionAsync({ maxAge: LAST_FIX_MAX_AGE_MS }));
  }
}

export async function locateHere(): Promise<GeoFix | 'denied'> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') {
    return 'denied';
  }
  const position = await currentPosition();
  if (!position) {
    throw new Error("Couldn't get the phone's location.");
  }
  const { latitude, longitude, accuracy } = position.coords;
  return {
    lat: latitude,
    lng: longitude,
    accuracy: accuracy ?? null,
    address: await addressAt(latitude, longitude),
    source: 'gps',
  };
}

function cityTries(address: string): readonly PlaceCity[] {
  return address.includes(',') || PLACE_CITIES.some((city) => city.named.test(address)) ? [] : PLACE_CITIES;
}

function inCities(results: Location.LocationGeocodedLocation[], address: string): GeoFix[] {
  const seen = new Set<CityId>();
  const fixes: GeoFix[] = [];
  for (const result of results) {
    const city = cityAt(result.latitude, result.longitude);
    if (city && !seen.has(city.id)) {
      seen.add(city.id);
      fixes.push({ lat: result.latitude, lng: result.longitude, accuracy: null, address, source: 'typed' });
    }
  }
  return fixes;
}

const TRAILING_STATE = /^(?:ca|calif|california|usa|us|\d{5}(?:-\d{4})?)$/;

function endsWithPlace(address: string, place: string) {
  const words = address.toLowerCase().split(/[\s,]+/).filter(Boolean);
  while (words.length > 0 && TRAILING_STATE.test(words[words.length - 1])) {
    words.pop();
  }
  const name = place.toLowerCase().split(/\s+/).filter(Boolean);
  return name.length > 0 && words.length > name.length && name.every((word, index) => words[words.length - name.length + index] === word);
}

async function namesPlace(address: string, result: Location.LocationGeocodedLocation) {
  const places = await Location.reverseGeocodeAsync({ latitude: result.latitude, longitude: result.longitude }).catch(() => []);
  const city = places[0]?.city?.trim();
  return !!city && endsWithPlace(address, city);
}

const FALLBACK_M = 30;
const FALLBACK_LOOKUP_MS = 5_000;
const CITY_FALLBACKS = new Map<CityId, Promise<Point | null>>();

function metresApart(a: Point, b: Point) {
  const x = (a.lng - b.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180);
  const y = (a.lat - b.lat) * 110_540;
  return Math.hypot(x, y);
}

async function lookUpFallback(city: PlaceCity): Promise<Point | null> {
  const results = (await settleWithin(Location.geocodeAsync(`${city.name}, CA`), FALLBACK_LOOKUP_MS)) ?? [];
  const inside = results.find((result) => city.contains(result.latitude, result.longitude));
  return inside ? { lat: inside.latitude, lng: inside.longitude } : null;
}

function fallbackPoint(city: PlaceCity, fallbacks: Map<CityId, Promise<Point | null>>) {
  let lookup = fallbacks.get(city.id);
  if (!lookup) {
    lookup = lookUpFallback(city);
    fallbacks.set(city.id, lookup);
  }
  return lookup;
}

async function cityTry(address: string, city: PlaceCity, fallbacks: Map<CityId, Promise<Point | null>>) {
  const results = await Location.geocodeAsync(`${address}, ${city.name}, CA`).catch(() => []);
  if (!results.some((result) => city.contains(result.latitude, result.longitude))) {
    return results;
  }
  const fallback = await fallbackPoint(city, fallbacks);
  return fallback ? results.filter((result) => metresApart({ lat: result.latitude, lng: result.longitude }, fallback) > FALLBACK_M) : results;
}

export async function geocodeAddress(text: string, fallbacks: Map<CityId, Promise<Point | null>> = CITY_FALLBACKS): Promise<GeoFix[] | 'outside' | 'unplaced'> {
  const address = text.trim();
  const typed = await Location.geocodeAsync(address).catch(() => []);
  const here = inCities(typed, address);
  if (here.length > 0) {
    return here;
  }
  if (typed.length > 0 && (await namesPlace(address, typed[0]))) {
    return 'outside';
  }
  const tried: Location.LocationGeocodedLocation[] = [];
  for (const city of cityTries(address)) {
    tried.push(...(await cityTry(address, city, fallbacks)));
  }
  const found = inCities(tried, address);
  return found.length > 0 ? found : typed.length > 0 ? 'unplaced' : [];
}

export const SOURCE_LABEL: Record<LocationSource, string> = {
  gps: 'your location',
  photo: 'from the photo',
  typed: 'address you entered',
};
