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

export type Placed<T> = { kind: 'ready' | 'outside'; fix: T; phoneForPhoto: boolean };

export function placeFix<T extends Point & { source: string }>(fix: T, chosenPhoto = false): Placed<T> {
  const phoneForPhoto = chosenPhoto && fix.source === 'gps';
  return { kind: inSanFrancisco(fix.lat, fix.lng) ? 'ready' : 'outside', fix, phoneForPhoto };
}

export function outsideNote(source: string, phoneForPhoto = false) {
  const where =
    source === 'photo'
      ? 'The photo was taken outside San Francisco.'
      : phoneForPhoto
        ? "This photo's location couldn't be read, and your phone is outside San Francisco."
        : 'Your phone is outside San Francisco.';
  return `${where} Fixline routes San Francisco 311 reports only, so enter a San Francisco address.`;
}

export function phoneForPhotoNote() {
  return "This photo's location couldn't be read, so Fixline used your phone's. If you took the photo somewhere else, change the location.";
}

export function noLocationNote(denied: boolean, chosenPhoto: boolean) {
  const phone = denied ? 'location access is off' : "your phone couldn't find its location";
  return chosenPhoto
    ? `This photo's location couldn't be read, and ${phone}.`
    : `${phone.charAt(0).toUpperCase()}${phone.slice(1)}.`;
}

export function placedNote(placed: Placed<{ source: string }>) {
  if (placed.kind === 'outside') {
    return outsideNote(placed.fix.source, placed.phoneForPhoto);
  }
  return placed.phoneForPhoto ? phoneForPhotoNote() : null;
}

const SF_TIME_ZONE = 'America/Los_Angeles';

function phoneDate(now: Date) {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

function partsDate(formatter: Intl.DateTimeFormat, now: Date) {
  try {
    const parts = formatter.formatToParts(now);
    const part = (kind: string) => parts.find((p) => p.type === kind)?.value ?? '';
    const [year, month, day] = [part('year'), part('month'), part('day')];
    return /^\d{4}$/.test(year) && /^\d{2}$/.test(month) && /^\d{2}$/.test(day) ? `${year}-${month}-${day}` : null;
  } catch {
    return null;
  }
}

function usDate(formatter: Intl.DateTimeFormat, now: Date) {
  try {
    const { locale } = formatter.resolvedOptions();
    if (locale !== 'en' && !locale.startsWith('en-US')) {
      return null;
    }
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(formatter.format(now).replace(/[^\d/]/g, ''));
    return match ? `${match[3]}-${match[1]}-${match[2]}` : null;
  } catch {
    return null;
  }
}

export function sanFranciscoDate(now: Date = new Date()) {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: SF_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return partsDate(formatter, now) ?? usDate(formatter, now) ?? phoneDate(now);
  } catch {
    return phoneDate(now);
  }
}
