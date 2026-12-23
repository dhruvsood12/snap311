import { File } from 'expo-file-system';
import { MAP_WRITE_TIMEOUT_MS, retryAfterSeconds } from '../mapWrite';
import {
  ApiError,
  type Api,
  type Classification,
  type CityContext,
  type JurisdictionBadRequest,
  type JurisdictionResponse,
  type JurisdictionUnavailable,
  MapWriteError,
  type Report,
} from './types';

export const CLASSIFY_TIMEOUT_MS = 10_000;
const CONTEXT_TIMEOUT_MS = 9_000;
const REPORT_TIMEOUT_MS = 45_000;
const JURISDICTION_TIMEOUT_MS = 5_000;
const JURISDICTION_ERROR_BODIES = new Set([400, 503]);
const REPORT_NOT_YET = 'the report writer is not yet available for this city';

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

function statusError(res: Response) {
  return new ApiError(res.status, `The server returned ${res.status} ${res.statusText}`.trim());
}

async function readJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    throw statusError(res);
  }
  return (await res.json()) as T;
}

async function postMapWrite(url: string, request: unknown, field: 'id' | 'confirmations') {
  const controller = new AbortController();
  let giveUp: (reason: unknown) => void = () => {};
  const late = new Promise<never>((_, reject) => {
    giveUp = reject;
  });
  const timer = setTimeout(() => {
    controller.abort();
    giveUp(controller.signal.reason);
  }, MAP_WRITE_TIMEOUT_MS);
  try {
    const res = await Promise.race([
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal: controller.signal,
      }),
      late,
    ]);
    const answer = (await Promise.race([res.json().catch(() => null), late])) as Record<string, unknown> | null;
    const value = answer?.[field];
    if (res.status === 200 && (field === 'id' ? typeof value === 'string' : typeof value === 'number')) {
      return value;
    }
    const error = typeof answer?.error === 'string' ? answer.error : null;
    throw new MapWriteError(res.status, error, retryAfterSeconds(res.headers?.get?.('retry-after')));
  } catch (error) {
    if (controller.signal.aborted) {
      throw new TimeoutError(`The server didn't answer within ${MAP_WRITE_TIMEOUT_MS / 1000} s.`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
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
      if (res.status === 503) {
        const body = (await res.json().catch(() => null)) as { detail?: unknown } | null;
        if (body?.detail === REPORT_NOT_YET) {
          throw new ApiError(503, 'The report writer is not yet available for this city.', 'not_yet');
        }
        throw statusError(res);
      }
      return readJson<Report>(res);
    },

    async jurisdiction(location) {
      const query = new URLSearchParams({ lat: String(location.lat), lng: String(location.lng) });
      const res = await fetchWithTimeout(`${base}/jurisdiction?${query.toString()}`, {}, JURISDICTION_TIMEOUT_MS);
      if (JURISDICTION_ERROR_BODIES.has(res.status)) {
        try {
          return (await res.json()) as JurisdictionUnavailable | JurisdictionBadRequest;
        } catch {
          throw statusError(res);
        }
      }
      return readJson<JurisdictionResponse>(res);
    },

    async mapSave(request) {
      return { id: (await postMapWrite(`${base}/map/save`, request, 'id')) as string };
    },

    async mapConfirm(request) {
      return { confirmations: (await postMapWrite(`${base}/map/confirm`, request, 'confirmations')) as number };
    },
  };
}
