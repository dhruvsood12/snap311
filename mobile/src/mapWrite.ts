import type { MapConfirmRequest, MapSaveRequest, WorkGroup } from './api/types';
import type { NewReport } from './live';

export const MAP_WRITE_TIMEOUT_MS = 12_000;

export type MapDraft = NewReport & { jurisdiction?: string; authority_group?: WorkGroup };

type RandomSource = { getRandomValues?: (bytes: Uint8Array) => unknown };

export function roundCoord(value: number) {
  return Math.round(value * 1000) / 1000 || 0;
}

export function newRequestId(random: RandomSource | undefined = (globalThis as { crypto?: RandomSource }).crypto) {
  const bytes = new Uint8Array(16);
  if (random && typeof random.getRandomValues === 'function') {
    random.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function saveBody(draft: MapDraft, requestId: string): MapSaveRequest {
  const body: MapSaveRequest = {
    request_id: requestId,
    category: draft.category,
    display_name: draft.display_name,
    agency: draft.agency,
    lat: roundCoord(draft.lat),
    lng: roundCoord(draft.lng),
    location_source: draft.location_source,
    language: draft.language,
    model_label: draft.model_label,
    confidence: draft.confidence,
    chosen_by: draft.chosen_by,
    agrees_with_classifier: draft.agrees_with_classifier,
    model_version: draft.model_version,
  };
  if (draft.submitted_label !== undefined) {
    body.submitted_label = draft.submitted_label;
  }
  if (draft.city_open_nearby !== undefined) {
    body.city_open_nearby = draft.city_open_nearby;
  }
  if (draft.jurisdiction !== undefined) {
    body.jurisdiction = draft.jurisdiction;
  }
  if (draft.authority_group !== undefined) {
    body.authority_group = draft.authority_group;
  }
  return body;
}

export function draftKey(draft: MapDraft) {
  return JSON.stringify(saveBody(draft, ''));
}

export function confirmBody(id: string, requestId: string): MapConfirmRequest {
  return { id, request_id: requestId };
}

export function retryAfterSeconds(value: string | null | undefined) {
  const text = value?.trim() ?? '';
  return /^\d{1,9}$/.test(text) ? Number(text) : null;
}
