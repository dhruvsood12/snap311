export const OFFLINE_AFTER_MS = 8000;

export type MapStatus = 'loading' | 'offline' | 'ready';

export type MapNews = 'offline' | 'loaded';

export function mapStatus({ loaded, connected, waited }: { loaded: boolean; connected: boolean; waited: boolean }): MapStatus {
  if (loaded) {
    return 'ready';
  }
  return waited && !connected ? 'offline' : 'loading';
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
