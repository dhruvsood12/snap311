import { File } from 'expo-file-system';
import { ApiError, type Api, type Classification, type CityContext, type JurisdictionResponse, type Report } from './types';

export const CLASSIFY_TIMEOUT_MS = 10_000;
const CONTEXT_TIMEOUT_MS = 9_000;
const REPORT_TIMEOUT_MS = 45_000;
const JURISDICTION_TIMEOUT_MS = 5_000;

export class TimeoutError extends Error {}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (e) {
    if (controller.signal.aborted) {
      throw new TimeoutError(`The server didn't answer within ${timeoutMs / 1000} s.`);
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function readJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    throw new ApiError(res.status, `The server returned ${res.status} ${res.statusText}`.trim());
  }
  return (await res.json()) as T;
}

export function httpApi(baseUrl: string): Api {
  const base = baseUrl.replace(/\/+$/, '');

  return {
    async classify(photo, location) {
      const form = new FormData();
      form.append('image', new File(photo.uri), 'photo.jpg');
      if (location) {
        form.append('lat', String(location.lat));
        form.append('lng', String(location.lng));
      }
      const res = await fetchWithTimeout(`${base}/classify`, { method: 'POST', body: form }, CLASSIFY_TIMEOUT_MS);
      return readJson<Classification>(res);
    },

    async context(label, location) {
      const query = new URLSearchParams({
        label,
        lat: String(location.lat),
        lng: String(location.lng),
      });
      const res = await fetchWithTimeout(`${base}/context?${query.toString()}`, {}, CONTEXT_TIMEOUT_MS);
      return readJson<CityContext>(res);
    },

    async report(request) {
      const res = await fetchWithTimeout(
        `${base}/report`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(request),
        },
        REPORT_TIMEOUT_MS,
      );
      return readJson<Report>(res);
    },

    async jurisdiction(location) {
      const query = new URLSearchParams({ lat: String(location.lat), lng: String(location.lng) });
      const res = await fetchWithTimeout(`${base}/jurisdiction?${query.toString()}`, {}, JURISDICTION_TIMEOUT_MS);
      if (res.status === 503) {
        return (await res.json()) as JurisdictionResponse;
      }
      return readJson<JurisdictionResponse>(res);
    },
  };
}
