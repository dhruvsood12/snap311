import type { MapWriteError } from './api/types';

export type SaveProblem = 'busy' | 'limited' | 'rejected' | 'failed';

export type PlusOneProblem = 'busy' | 'gone' | 'error';

export type MapOutcome = 'busy' | 'limited' | 'rejected' | 'gone' | 'failed';

export type MapAnswer = { status: number; error: string | null };

const REFUSED: Readonly<Record<number, readonly string[]>> = {
  400: ['bad_request'],
  413: ['too_large'],
  415: ['unsupported_media_type'],
  422: ['map_rejected', 'encampment_not_mapped'],
};

export function mapOutcome(op: 'save' | 'confirm', answer: MapAnswer | null): MapOutcome {
  if (!answer) {
    return 'failed';
  }
  const { status, error } = answer;
  if (op === 'confirm' && status === 404 && error === 'not_found') {
    return 'gone';
  }
  if (status === 429 && error === 'caller_limited') {
    return 'limited';
  }
  if (status === 429 && error === 'rate_limited') {
    return 'busy';
  }
  if (error !== null && REFUSED[status]?.includes(error)) {
    return 'rejected';
  }
  return 'failed';
}

export function offersRetry(outcome: string) {
  return outcome === 'busy' || outcome === 'limited' || outcome === 'failed';
}

export function answered(outcome: MapOutcome) {
  return outcome === 'rejected' || outcome === 'gone';
}

function writeAnswer(error: unknown): MapWriteError | null {
  return error instanceof Error && error.name === 'MapWriteError' ? (error as MapWriteError) : null;
}

export function writeOutcome(op: 'save' | 'confirm', error: unknown) {
  return mapOutcome(op, writeAnswer(error));
}

export function waitWords(seconds: number | null) {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return 'a minute';
  }
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 2) {
    return 'a minute';
  }
  if (minutes < 90) {
    return `${minutes} minutes`;
  }
  return `${Math.ceil(seconds / 3600)} hours`;
}

export function writeWait(error: unknown) {
  return waitWords(writeAnswer(error)?.retryAfter ?? null);
}

export function plusOneProblem(error: unknown): PlusOneProblem {
  const outcome = writeOutcome('confirm', error);
  return outcome === 'gone' ? 'gone' : outcome === 'busy' || outcome === 'limited' ? 'busy' : 'error';
}

export function plusOneAnswered(error: unknown) {
  return answered(writeOutcome('confirm', error));
}

export function saveProblem(error: unknown): SaveProblem {
  const outcome = writeOutcome('save', error);
  return outcome === 'gone' ? 'failed' : outcome;
}

export const NOT_MAPPED: ReadonlySet<string> = new Set(['encampment']);

export const MAP_JURISDICTIONS: ReadonlySet<string> = new Set(['sf', 'la', 'sd', 'ca_generic', 'outside_ca']);

export function onMap(category: unknown) {
  return !NOT_MAPPED.has(typeof category === 'string' ? category.trim().toLowerCase() : '');
}

export function mapJurisdiction(id: string | null | undefined): string | null {
  return id && MAP_JURISDICTIONS.has(id) ? id : null;
}
