import * as Location from 'expo-location';
import { Platform } from 'react-native';
import { PLACE_CITIES, cityAt } from './place';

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

function geocodeQueries(address: string) {
  if (address.includes(',') || PLACE_CITIES.some((city) => city.named.test(address))) {
    return [address];
  }
  return [address, ...PLACE_CITIES.map((city) => `${address}, ${city.name}, CA`)];
}

function placed(results: Location.LocationGeocodedLocation[], address: string): GeoFix | null {
  const best = results.find((result) => cityAt(result.latitude, result.longitude) !== null);
  return best ? { lat: best.latitude, lng: best.longitude, accuracy: null, address, source: 'typed' } : null;
}

export async function geocodeAddress(text: string): Promise<GeoFix | 'outside' | null> {
  const address = text.trim();
  const [asTyped, ...inCities] = geocodeQueries(address);
  const typed = await Location.geocodeAsync(asTyped).catch(() => []);
  if (typed.length > 0) {
    return placed(typed, address) ?? 'outside';
  }
  for (const query of inCities) {
    const best = placed(await Location.geocodeAsync(query).catch(() => []), address);
    if (best) {
      return best;
    }
  }
  return null;
}

export const SOURCE_LABEL: Record<LocationSource, string> = {
  gps: 'your location',
  photo: 'from the photo',
  typed: 'address you entered',
};
