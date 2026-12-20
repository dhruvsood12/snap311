import * as Location from 'expo-location';
import { Platform } from 'react-native';
import { type CityId, PLACE_CITIES, type PlaceCity, type Point, cityAt, endsWithPlace, withoutCityName, withoutUnit } from './place';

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

function namedCities(core: string) {
  return PLACE_CITIES.filter((city) => city.named.test(core));
}

function cityTries(core: string, bias: CityId | null, placed: ReadonlySet<CityId>): { city: PlaceCity; query: string }[] {
  const named = namedCities(core);
  const lower = core.toLowerCase();
  if (named.length > 1 || named.some((city) => lower.includes(city.name.toLowerCase()))) {
    return [];
  }
  if (named.length === 1) {
    const query = withoutCityName(core, named[0]);
    return placed.has(named[0].id) || !query ? [] : [{ city: named[0], query }];
  }
  if (core.includes(',')) {
    return [];
  }
  const first = PLACE_CITIES.find((city) => city.id === bias);
  const order = first ? [first, ...PLACE_CITIES.filter((city) => city !== first)] : PLACE_CITIES;
  return order.filter((city) => !placed.has(city.id)).map((city) => ({ city, query: core }));
}

async function phoneCity(): Promise<CityId | null> {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    if (status !== 'granted') {
      return null;
    }
    const last = await Location.getLastKnownPositionAsync();
    return last ? (cityAt(last.coords.latitude, last.coords.longitude)?.id ?? null) : null;
  } catch {
    return null;
  }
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

async function namesPlace(core: string, result: Location.LocationGeocodedLocation) {
  const places = await Location.reverseGeocodeAsync({ latitude: result.latitude, longitude: result.longitude }).catch(() => []);
  const city = places[0]?.city?.trim();
  return !!city && endsWithPlace(core, city);
}

const FALLBACK_M = 30;
const FALLBACK_LOOKUP_MS = 5_000;
const FALLBACK_RETRY_MS = 60_000;

type Fallback = { lookup: Promise<Point | null>; settled: boolean; point: Point | null; at: number };

const CITY_FALLBACKS = new Map<CityId, Fallback>();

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

function fallbackPoint(city: PlaceCity, fallbacks: Map<CityId, Fallback>) {
  const known = fallbacks.get(city.id);
  if (known && (!known.settled || known.point !== null || Date.now() - known.at < FALLBACK_RETRY_MS)) {
    return known.lookup;
  }
  const entry: Fallback = { lookup: Promise.resolve(null), settled: false, point: null, at: Date.now() };
  entry.lookup = lookUpFallback(city).then((point) => {
    entry.settled = true;
    entry.point = point;
    entry.at = Date.now();
    return point;
  });
  fallbacks.set(city.id, entry);
  return entry.lookup;
}

async function withoutFallbacks(results: Location.LocationGeocodedLocation[], fallbacks: Map<CityId, Fallback>) {
  const kept: Location.LocationGeocodedLocation[] = [];
  for (const result of results) {
    const city = cityAt(result.latitude, result.longitude);
    if (!city) {
      continue;
    }
    const fallback = await fallbackPoint(city, fallbacks);
    if (!fallback || metresApart({ lat: result.latitude, lng: result.longitude }, fallback) > FALLBACK_M) {
      kept.push(result);
    }
  }
  return kept;
}

async function cityTry(query: string, city: PlaceCity, fallbacks: Map<CityId, Fallback>) {
  const results = await Location.geocodeAsync(`${query}, ${city.name}, CA`).catch(() => []);
  return withoutFallbacks(
    results.filter((result) => city.contains(result.latitude, result.longitude)),
    fallbacks,
  );
}

export async function geocodeAddress(
  text: string,
  fallbacks: Map<CityId, Fallback> = CITY_FALLBACKS,
  near?: CityId | null,
): Promise<GeoFix[] | 'outside' | 'unplaced'> {
  const address = text.trim();
  const core = withoutUnit(address);
  const open = !core.includes(',') && namedCities(core).length === 0;
  const bias = open ? (near === undefined ? await phoneCity() : near) : null;
  const typed = await Location.geocodeAsync(address).catch(() => []);
  const bare = await withoutFallbacks(typed, fallbacks);
  const away = typed.find((result) => cityAt(result.latitude, result.longitude) === null);
  if (bare.length === 0 && away && (await namesPlace(core, away))) {
    return 'outside';
  }
  const placed = new Set(bare.map((result) => cityAt(result.latitude, result.longitude)?.id).filter((id): id is CityId => !!id));
  const tried: Location.LocationGeocodedLocation[] = [];
  for (const { city, query } of cityTries(core, bias, placed)) {
    if (bias && (tried.length > 0 || bare.length > 0) && city.id !== bias) {
      break;
    }
    tried.push(...(await cityTry(query, city, fallbacks)));
  }
  const found = inCities(bias ? [...tried, ...bare] : [...bare, ...tried], address);
  return found.length > 0 ? found : away ? 'unplaced' : [];
}

export const SOURCE_LABEL: Record<LocationSource, string> = {
  gps: 'your location',
  photo: 'from the photo',
  typed: 'address you entered',
};
