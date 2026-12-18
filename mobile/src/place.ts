export type Point = { lat: number; lng: number };

const CALIFORNIA: [number, number][][] = [
  [
    [-124.514, 40.424], [-124.23, 40.958], [-124.286, 41.136], [-124.206, 41.267], [-124.276, 41.345], [-124.248, 41.394],
    [-124.168, 41.43], [-124.245, 41.665], [-124.41, 41.743], [-124.472, 41.817], [-124.432, 41.904], [-124.316, 41.9],
    [-124.321, 41.958], [-124.398, 42], [-124.39, 42.025], [-119.967, 42.022], [-119.968, 39.012], [-117.489, 37.249],
    [-114.604, 35.016], [-114.602, 34.881], [-114.442, 34.726], [-114.348, 34.478], [-114.152, 34.368], [-114.097, 34.267],
    [-114.212, 34.163], [-114.402, 34.075], [-114.407, 34.012], [-114.491, 33.934], [-114.46, 33.708], [-114.506, 33.585],
    [-114.489, 33.551], [-114.609, 33.405], [-114.675, 33.389], [-114.683, 33.305], [-114.637, 33.254], [-114.671, 33.107],
    [-114.605, 33.053], [-114.504, 33.054], [-114.436, 32.981], [-114.436, 32.834], [-114.498, 32.783], [-114.49, 32.73],
    [-114.695, 32.693], [-117.234, 32.501], [-117.247, 32.588], [-117.324, 32.625], [-117.354, 32.685], [-117.358, 32.905],
    [-117.465, 33.164], [-117.593, 33.291], [-118.144, 33.667], [-118.32, 33.632], [-118.493, 33.708], [-118.522, 33.78],
    [-118.483, 33.845], [-118.573, 33.96], [-118.819, 33.92], [-118.896, 33.96], [-119.171, 34.015], [-119.242, 34.041],
    [-119.358, 34.214], [-119.599, 34.335], [-119.721, 34.309], [-120.145, 34.395], [-120.461, 34.365], [-120.551, 34.403],
    [-120.588, 34.469], [-120.705, 34.505], [-120.747, 34.575], [-120.702, 34.691], [-120.736, 34.746], [-120.711, 34.828],
    [-120.768, 34.9], [-120.722, 35.08], [-120.815, 35.092], [-120.944, 35.17], [-120.995, 35.248], [-120.964, 35.369],
    [-121.063, 35.398], [-121.221, 35.559], [-121.348, 35.605], [-121.428, 35.749], [-121.526, 35.824], [-121.59, 35.928],
    [-121.658, 35.962], [-121.753, 36.11], [-121.987, 36.272], [-122.077, 36.574], [-122.038, 36.656], [-122.106, 36.889],
    [-122.4, 37.046], [-122.495, 37.167], [-122.5, 37.343], [-122.608, 37.492], [-122.619, 37.777], [-122.777, 37.838],
    [-122.891, 37.939], [-122.977, 37.913], [-123.092, 37.939], [-123.119, 38.012], [-123.052, 38.144], [-123.165, 38.283],
    [-123.194, 38.373], [-123.384, 38.49], [-123.535, 38.661], [-123.815, 38.88], [-123.844, 38.962], [-123.795, 39.033],
    [-123.929, 39.346], [-123.921, 39.459], [-123.872, 39.547], [-123.935, 39.775], [-124.198, 40.017], [-124.179, 40.044],
    [-124.452, 40.225], [-124.462, 40.352],
  ],
  [
    [-118.691, 33.515], [-118.638, 33.554], [-118.525, 33.558], [-118.311, 33.469], [-118.212, 33.346], [-118.243, 33.224],
    [-118.534, 33.27], [-118.584, 33.358], [-118.683, 33.43],
  ],
  [
    [-118.672, 32.973], [-118.7, 32.973], [-118.712, 33.024], [-118.676, 33.096], [-118.59, 33.114], [-118.522, 33.096],
    [-118.419, 32.978], [-118.26, 32.869], [-118.269, 32.78], [-118.398, 32.726], [-118.484, 32.738], [-118.579, 32.811],
  ],
  [
    [-119.12, 33.409], [-119.135, 33.536], [-119.032, 33.567], [-118.963, 33.547], [-118.929, 33.488], [-118.955, 33.41],
    [-119.035, 33.38],
  ],
  [
    [-120.496, 33.956], [-120.615, 34.086], [-120.593, 34.154], [-120.421, 34.188], [-120.334, 34.166], [-120.241, 34.087],
    [-120.004, 34.112], [-119.91, 34.16], [-119.657, 34.107], [-119.555, 34.136], [-119.457, 34.093], [-119.333, 34.095],
    [-119.259, 34.021], [-119.277, 33.97], [-119.364, 33.929], [-119.485, 33.945], [-119.823, 33.872], [-119.893, 33.897],
    [-120.118, 33.814], [-120.244, 33.864], [-120.311, 33.939],
  ],
  [
    [-119.666, 33.248], [-119.642, 33.331], [-119.52, 33.362], [-119.358, 33.288], [-119.327, 33.218], [-119.377, 33.157],
    [-119.486, 33.137], [-119.598, 33.166],
  ],
  [
    [-123.146, 37.844], [-123.052, 37.837], [-122.922, 37.747], [-122.902, 37.695], [-122.942, 37.631], [-123.033, 37.592],
    [-123.191, 37.729], [-123.201, 37.802],
  ],
];

export function inCalifornia(lat: number, lng: number) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return false;
  }
  let inside = false;
  for (const ring of CALIFORNIA) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
        inside = !inside;
      }
    }
  }
  return inside;
}

export type Placed<T> = { kind: 'ready' | 'outside'; fix: T; phoneForPhoto: boolean };

export function placeFix<T extends Point & { source: string }>(fix: T, chosenPhoto = false): Placed<T> {
  const phoneForPhoto = chosenPhoto && fix.source === 'gps';
  return { kind: inCalifornia(fix.lat, fix.lng) ? 'ready' : 'outside', fix, phoneForPhoto };
}

export function outsideNote(source: string, phoneForPhoto = false) {
  const where =
    source === 'photo'
      ? 'The photo was taken outside California.'
      : phoneForPhoto
        ? "This photo's location couldn't be read, and your phone is outside California."
        : 'Your phone is outside California.';
  return `${where} Fixline covers California only, so enter a California address.`;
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

const PACIFIC_TIME_ZONE = 'America/Los_Angeles';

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

export function pacificDate(now: Date = new Date()) {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: PACIFIC_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return partsDate(formatter, now) ?? usDate(formatter, now) ?? phoneDate(now);
  } catch {
    return phoneDate(now);
  }
}

export const sanFranciscoDate = pacificDate;
