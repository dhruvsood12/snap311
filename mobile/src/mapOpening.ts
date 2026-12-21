import type { Region } from 'react-native-maps';
import { type CityId, cityAt } from './place';

export const SAN_FRANCISCO: Region = {
  latitude: 37.7599,
  longitude: -122.4348,
  latitudeDelta: 0.13,
  longitudeDelta: 0.1,
};

export const LOS_ANGELES: Region = {
  latitude: 34.0537,
  longitude: -118.2428,
  latitudeDelta: 0.13,
  longitudeDelta: 0.1,
};

export const SAN_DIEGO: Region = {
  latitude: 32.7157,
  longitude: -117.1611,
  latitudeDelta: 0.13,
  longitudeDelta: 0.1,
};

export const CITY_REGIONS: Readonly<Record<CityId, Region>> = { sf: SAN_FRANCISCO, la: LOS_ANGELES, sd: SAN_DIEGO };

type LocationReader = {
  getForegroundPermissionsAsync: () => Promise<{ status: string }>;
  getLastKnownPositionAsync: () => Promise<{ coords: { latitude: number; longitude: number } } | null>;
};

export async function openingRegion(location: LocationReader): Promise<Region> {
  try {
    const { status } = await location.getForegroundPermissionsAsync();
    if (status !== 'granted') {
      return SAN_FRANCISCO;
    }
    const last = await location.getLastKnownPositionAsync();
    const city = last ? cityAt(last.coords.latitude, last.coords.longitude) : null;
    return city ? CITY_REGIONS[city.id] : SAN_FRANCISCO;
  } catch {
    return SAN_FRANCISCO;
  }
}

export function openingCamera(move: (region: Region) => void) {
  let touched = false;
  let ready = false;
  let moved = false;
  let pending: Region | null = null;
  const apply = () => {
    if (!moved && !touched && ready && pending) {
      moved = true;
      move(pending);
    }
  };
  return {
    touched() {
      touched = true;
    },
    ready() {
      ready = true;
      apply();
    },
    arrive(region: Region) {
      pending = region;
      apply();
    },
  };
}

let sessionCamera: Region | null = null;

export function savedCamera() {
  return sessionCamera;
}

export function saveCamera(region: Region) {
  sessionCamera = region;
}
