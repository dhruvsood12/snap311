export type Point = { lat: number; lng: number };

export const SF_BOUNDS = { south: 37.708, north: 37.84, west: -122.53, east: -122.34 };

const MARIN_HEADLANDS = { south: 37.812, east: -122.44 };

export function inSanFrancisco(lat: number, lng: number) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= SF_BOUNDS.south &&
    lat <= SF_BOUNDS.north &&
    lng >= SF_BOUNDS.west &&
    lng <= SF_BOUNDS.east &&
    !(lat > MARIN_HEADLANDS.south && lng < MARIN_HEADLANDS.east)
  );
}

export function placeFix<T extends Point>(fix: T): { kind: 'ready'; fix: T } | { kind: 'outside'; fix: T } {
  return inSanFrancisco(fix.lat, fix.lng) ? { kind: 'ready', fix } : { kind: 'outside', fix };
}

export function outsideNote(source: string) {
  const where = source === 'photo' ? 'The photo was taken outside San Francisco.' : 'Your phone is outside San Francisco.';
  return `${where} Fixline routes San Francisco 311 reports only, so enter a San Francisco address.`;
}
