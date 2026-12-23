export const OFFLINE_AFTER_MS = 8000;
export const CONNECTING = 'Connecting to the live map…';
export const CONNECTING_SPOKEN_MS = 2000;

export type MapStatus = 'loading' | 'offline' | 'ready';

export type MapNews = 'offline' | 'loaded';

export function mapStatus({ loaded, waited, warned }: { loaded: boolean; waited: boolean; warned: boolean }): MapStatus {
  if (loaded) {
    return 'ready';
  }
  return warned || waited ? 'offline' : 'loading';
}

export function statusNews(said: MapNews | null, now: MapStatus): MapNews | null {
  if (now === 'ready') {
    return said === 'loaded' ? null : 'loaded';
  }
  if (now === 'offline') {
    return said === null ? 'offline' : null;
  }
  return null;
}
